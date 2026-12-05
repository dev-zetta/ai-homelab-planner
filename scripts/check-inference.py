#!/usr/bin/env python3
"""Run the v1.1.0 NVIDIA CUDA and AMD ROCm inference acceptance checks."""

import argparse
import csv
import hashlib
import http.client
import json
import platform
import re
import signal
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parent
DOCKER = ["docker", "--context", "default"]
PCI_VENDORS = {"0x10de": "NVIDIA", "0x1002": "AMD"}
PROMPT = "What is 2 plus 2? Reply with one number."


def save_json(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def bundle_results(output):
    archive = output.parent / f"{output.name}.zip"
    temporary = tempfile.NamedTemporaryFile(dir=output.parent, prefix=f".{output.name}-", delete=False)
    temporary_path = Path(temporary.name)
    try:
        with temporary, ZipFile(temporary, "w", compression=ZIP_DEFLATED) as bundle:
            for path in sorted(output.rglob("*")):
                if path.suffix in {".json", ".log"} and not path.is_symlink() and path.is_file():
                    bundle.write(path, path.relative_to(output).as_posix())
        temporary_path.replace(archive)
    finally:
        temporary_path.unlink(missing_ok=True)
    return archive


def command(args, log, timeout=30, *, merge_stderr=False):
    with log.open("ab") as output:
        output.write((f"\n$ {args!r}\n").encode())
        output.flush()
        result = subprocess.run(
            args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT if merge_stderr else output,
            text=True, errors="replace", timeout=timeout,
        )
        output.write(result.stdout.encode())
        if result.returncode:
            raise RuntimeError(f"{' '.join(args)} exited {result.returncode}. See {log.name}.")
        return result.stdout.strip()


def detect_gpus():
    devices = []
    for pci in sorted(Path("/sys/bus/pci/devices").glob("*")):
        try:
            vendor = PCI_VENDORS.get((pci / "vendor").read_text().strip())
            pci_class = (pci / "class").read_text().strip()
            if vendor and pci_class.startswith(("0x03", "0x12")):
                driver = pci / "driver"
                devices.append({
                    "vendor": vendor,
                    "pciAddress": pci.name,
                    "pciDevice": (pci / "device").read_text().strip(),
                    "kernelDriver": driver.resolve().name if driver.is_symlink() else None,
                })
        except FileNotFoundError:
            continue
    return devices


def checked_gguf(spec, path, output):
    model = path.resolve() if path else output / spec["name"]
    if path is None:
        url = f"https://registry.ollama.ai/v2/library/qwen3/blobs/sha256:{spec['sha256']}"
        command(["curl", "-fL", "--retry", "3", "-o", str(model), url],
                output / "gguf-download.log", timeout=3600)
    digest = hashlib.sha256()
    with model.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest() != spec["sha256"]:
        raise ValueError(f"GGUF SHA-256 mismatch for {model}")
    return model


def request(port, path, payload=None, timeout=10):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        if payload is None:
            conn.request("GET", path)
        else:
            conn.request("POST", path, json.dumps(payload), {"Content-Type": "application/json"})
        response = conn.getresponse()
        return response.status, response.read()
    finally:
        conn.close()


def wait_for_models(compose, port, path, log):
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        try:
            status, body = request(port, path, timeout=5)
            if status == 200:
                return json.loads(body)
        except (OSError, http.client.HTTPException):
            pass
        states = command([*compose, "ps", "-a", "--format", "{{.State}}"], log)
        if not states or states in {"exited", "dead", "restarting"}:
            raise RuntimeError(f"Container stopped before the model was ready (state: {states or 'absent'}).")
        time.sleep(5)
    raise TimeoutError("The model endpoint did not become ready within 15 minutes.")


def nvidia_compute_evidence(container, directory):
    log = directory / "commands.log"
    processes = command([*DOCKER, "top", container, "-eo", "pid"], log)
    pids = {line.strip() for line in processes.splitlines()[1:]}
    samples = command([
        "nvidia-smi", "--query-compute-apps=pid,gpu_uuid,used_gpu_memory",
        "--format=csv,noheader,nounits",
    ], log)
    records = []
    for row in csv.reader(samples.splitlines(), skipinitialspace=True):
        if len(row) == 3:
            pid, gpu, memory = (field.strip() for field in row)
            if pid in pids and memory.isdecimal() and int(memory) > 0:
                records.append({"pid": pid, "gpuUuid": gpu, "usedMiB": int(memory)})
    save_json(directory / "gpu-processes.json", records)
    if records:
        return f"Container GPU process used {records[0]['usedMiB']} MiB."
    return None


def gpu_evidence(vendor, service, container, directory, port, model, logs):
    if service == "ollama":
        status, body = request(port, "/api/ps")
        (directory / "ollama-ps.json").write_bytes(body)
        if status != 200:
            return None
        for loaded in json.loads(body)["models"]:
            if model in {loaded.get("name"), loaded.get("model")} and loaded.get("size_vram", 0) > 0:
                return f"Ollama reports {loaded['size_vram']} bytes of model VRAM."
        return None
    if service == "llama-cpp":
        match = re.search(r"offloaded [1-9]\d*/\d+ layers to GPU", logs)
        return match.group(0) if match else None
    if vendor == "NVIDIA":
        return nvidia_compute_evidence(container, directory)
    # The ROCm vLLM GPU engine logs its allocated GPU KV cache before serving inference.
    match = re.search(
        r"(?:GPU|ROCm|CUDA) KV cache size:\s*[1-9][\d,]* tokens"
        r"|\[gpu_worker\.py:\d+\] Available KV cache memory: (?:[1-9]\d*(?:\.\d+)?|0\.\d*[1-9]\d*) GiB",
        logs,
    )
    return match.group(0) if match else None


def run_check(vendor, service, recipe, gguf, directory, result):
    directory.mkdir()
    log = directory / "commands.log"
    compose_path = directory / "compose.json"
    config = recipe["compose"]
    container_config = config["services"][service]
    if service == "llama-cpp":
        # Use the verified host file with the same read-only container mount as the recipe.
        container_config["volumes"] = [{
            "type": "bind", "source": str(gguf).replace("$", "$$"),
            "target": "/models/model.gguf", "read_only": True, "bind": {"create_host_path": False},
        }]
    save_json(compose_path, config)
    project = f"inference110-{vendor.lower()}-{service}-{uuid.uuid4().hex[:8]}"
    compose = [*DOCKER, "compose", "-p", project, "-f", str(compose_path)]
    port = urlsplit(recipe["endpoint"]).port
    model = recipe["modelReference"]
    result["composeProject"] = project
    result["image"] = container_config["image"]
    result["model"] = str(gguf) if service == "llama-cpp" else model
    result["modelRevision"] = recipe.get("revision")
    command([*compose, "config", "--quiet"], log)
    container_log = directory / "container.log"
    try:
        command([*compose, "up", "-d"], log, timeout=3600)
        if command([*compose, "port", service, str(port)], log) != f"127.0.0.1:{port}":
            raise RuntimeError("The Compose service does not own the expected loopback endpoint.")
        container = command([*compose, "ps", "-q", service], log)
        result["imageId"] = command([*DOCKER, "inspect", "--format", "{{.Image}}", container], log)

        if service == "ollama":
            wait_for_models(compose, port, "/api/tags", log)
            command([*compose, "exec", "-T", "ollama", "ollama", "pull", model], log, timeout=3600)
            models = wait_for_models(compose, port, "/api/tags", log)
            result["modelRevision"] = next(
                (row.get("digest") for row in models["models"] if row.get("name") == model), None,
            )
            if not result["modelRevision"]:
                raise RuntimeError("Ollama did not report a digest for the requested model.")
            path = "/api/generate"
            payload = {"model": model, "prompt": PROMPT, "stream": False,
                       "options": {"temperature": 0, "num_predict": 64}}
        else:
            models = wait_for_models(compose, port, "/v1/models", log)
            path = "/v1/chat/completions"
            payload = {"model": models["data"][0]["id"], "messages": [{"role": "user", "content": PROMPT}],
                       "temperature": 0, "max_tokens": 64, "stream": False}
        save_json(directory / "models.json", models)
        save_json(directory / "request.json", payload)
        status, body = request(port, path, payload, timeout=180)
        (directory / "response.json").write_bytes(body)
        result["httpStatus"] = status
        if status != 200:
            raise RuntimeError(f"Inference returned HTTP {status}.")
        response = json.loads(body)
        if service == "ollama":
            answer = response.get("response") if response.get("done") is True else None
        else:
            answer = response["choices"][0]["message"].get("content")
        if not isinstance(answer, str) or not answer.strip():
            raise RuntimeError("Inference returned no completed text.")

        logs = command([*compose, "logs", "--no-color"], container_log, timeout=90, merge_stderr=True)
        evidence = gpu_evidence(vendor, service, container, directory, port, model, logs)
        if not evidence:
            raise RuntimeError("Inference returned text, but GPU execution could not be confirmed.")
        result["gpuEvidence"] = evidence
    finally:
        try:
            if not container_log.exists():
                command([*compose, "logs", "--no-color"], container_log, timeout=90, merge_stderr=True)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            result["logError"] = str(error)
        finally:
            try:
                command([*compose, "down", "--volumes"], log, timeout=120)
            except (OSError, RuntimeError, subprocess.SubprocessError) as error:
                result["cleanupError"] = str(error)
    if "cleanupError" in result:
        raise RuntimeError(result["cleanupError"])


def preflight(vendor, output):
    log = output / f"{vendor.lower()}-hardware.log"
    if vendor == "NVIDIA":
        command(["nvidia-smi", "--query-gpu=pci.bus_id,name,uuid,driver_version,memory.total",
                 "--format=csv"], log)
    elif not Path("/dev/kfd").exists() or not list(Path("/dev/dri").glob("renderD*")):
        raise RuntimeError("ROCm requires /dev/kfd and an accessible DRM render device.")


def interrupt_run(_signal, _frame):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--vendor", choices=["nvidia", "amd"], help="Limit checks to this detected vendor.")
    parser.add_argument("--gguf", type=Path, help="Use an existing copy of the exact GGUF instead of downloading it.")
    args = parser.parse_args()
    snapshot = json.loads((ROOT / "inference-v1.1.0.json").read_text(encoding="utf-8"))
    results_root = ROOT.parent / "test-results"
    results_root.mkdir(exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix="inference-v1.1.0-", dir=results_root))
    report_file = output / "report.json"
    signal.signal(signal.SIGTERM, interrupt_run)
    report = {
        "tag": snapshot["tag"], "sourceSha": snapshot["sourceSha"],
        "startedAt": datetime.now(timezone.utc).isoformat(),
        "kernel": platform.release(), "hardware": [], "checks": [], "status": "FAIL",
    }
    gguf = None
    exit_code = 1
    try:
        print(f"Saving logs and report in {output}", flush=True)
        if sys.platform != "linux":
            raise RuntimeError("Run these recipes on a native Linux Docker host.")
        report["hardware"] = detect_gpus()
        vendors = {gpu["vendor"] for gpu in report["hardware"]}
        if args.vendor:
            selected_vendor = {"nvidia": "NVIDIA", "amd": "AMD"}[args.vendor]
            vendors.intersection_update({selected_vendor})
        if not vendors:
            raise RuntimeError("No matching NVIDIA or AMD PCI GPU detected.")
        planned = [
            (vendor, service, recipe, {"vendor": vendor, "runtime": service, "status": "FAIL",
                                       "reason": "Check did not run."})
            for vendor, recipes in snapshot["checks"].items() if vendor in vendors
            for service, recipe in recipes.items()
        ]
        report["checks"] = [result for _, _, _, result in planned]
        log = output / "docker.log"
        host = command([*DOCKER, "context", "inspect", "default", "--format",
                        "{{.Endpoints.docker.Host}}"], log)
        if not host.startswith("unix://"):
            raise RuntimeError("Use a local Docker Engine on a Unix socket.")
        command([*DOCKER, "compose", "version"], log)
        vendor_errors = {}
        for vendor in sorted(vendors):
            try:
                preflight(vendor, output)
            except (OSError, RuntimeError, subprocess.SubprocessError) as error:
                vendor_errors[vendor] = str(error)

        for vendor, service, recipe, result in planned:
            print(f"{vendor} {service} ...", flush=True)
            result["reason"] = "Check was interrupted before completion."
            try:
                if vendor in vendor_errors:
                    raise RuntimeError(vendor_errors[vendor])
                if service == "llama-cpp" and gguf is None:
                    gguf = checked_gguf(snapshot["gguf"], args.gguf, output)
                    report["ggufSha256"] = snapshot["gguf"]["sha256"]
                directory = output / f"{vendor.lower()}-{service}"
                run_check(vendor, service, recipe, gguf, directory, result)
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError,
                    http.client.HTTPException, KeyError, IndexError, TypeError) as error:
                result["reason"] = str(error) or f"{type(error).__name__} reading runtime evidence."
            else:
                result["status"] = "PASS"
                result.pop("reason")
            save_json(report_file, report)
            print(f"  {result['status']} {result.get('reason', result.get('gpuEvidence', ''))}", flush=True)
        if all(result["status"] == "PASS" for result in report["checks"]):
            report["status"] = "PASS"
            exit_code = 0
    except KeyboardInterrupt:
        report["error"] = "Run interrupted."
        exit_code = 130
    except (OSError, RuntimeError, subprocess.SubprocessError) as error:
        report["error"] = str(error)
        print(report["error"], file=sys.stderr)
    finally:
        report["finishedAt"] = datetime.now(timezone.utc).isoformat()
        save_json(report_file, report)
        print(f"{report['status']} – {report_file}", flush=True)
        try:
            archive = bundle_results(output)
        except (OSError, RuntimeError) as error:
            print(f"Could not bundle results: {error}", file=sys.stderr)
            exit_code = exit_code or 1
        else:
            print(f"Results archive – {archive}", flush=True)
        finally:
            if args.gguf is None:
                (output / snapshot["gguf"]["name"]).unlink(missing_ok=True)
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
