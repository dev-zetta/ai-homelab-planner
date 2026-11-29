import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const upstreamRevision = "dfb3c9a54b092ad78681abb5a044e146398092a2";
const upstreamUrl = `https://raw.githubusercontent.com/RightNow-AI/RightNow-GPU-Database/${upstreamRevision}/data/all-gpus.json`;
const outputPath = resolve("data/gpus.json");

const inputFlag = process.argv.indexOf("--input");
const inputPath = inputFlag >= 0 ? process.argv[inputFlag + 1] : "";
if (inputFlag >= 0 && !inputPath) throw new Error("--input requires a JSON file path");

const existingCatalog = JSON.parse(await readFile(outputPath, "utf8"));
const existingByUpstreamId = new Map(existingCatalog.gpus.map(gpu => [gpu.upstreamId, gpu]));

const upstream = inputPath
  ? JSON.parse(await readFile(resolve(inputPath), "utf8"))
  : await fetch(upstreamUrl).then(response => {
      if (!response.ok) throw new Error(`GPU database download failed: ${response.status}`);
      return response.json();
    });

const arcProB70 = {
  id: "intel-arc-pro-b70",
  name: "Arc Pro B70",
  vendor: "intel",
  architecture: "Xe2-HPG",
  releaseDate: "2026-03-25",
  memorySize: 32,
  memoryType: "GDDR6",
  memoryBandwidth: 608,
  tdp: 230,
  busInterface: "PCIe 5.0 x16",
  url: "https://www.intel.com/content/www/us/en/products/sku/245797/intel-arc-pro-b70-graphics/specifications.html",
};

const legacyExceptions = [
  /^Tesla P40$/i,
  /^Tesla V100/i,
  /^Tesla T4$/i,
  /^Quadro GV100$/i,
  /^Quadro RTX/i,
  /^TITAN RTX$/i,
  /^Radeon Instinct MI(50|60)$/i,
  /^Radeon VII$/i,
];

const excludedNames = /Mobile|Laptop|Max-Q|Embedded|Jetson|DRIVE|GRID|CMP |P102|PG\d|DGXS|PROD|Arctic Sound|H3C|Subsystem|CNX|SXM|T4G|A100X|A30X|A10M|-\d+Q\b|OEM|GA10[234]\b|AD10[23456]\b|GDDR5X|Passive|^B\d{3}$|^GB10$|TiM\b|W\d{4}M\b|Radeon (?:Pro )?\d{4}M\b|Radeon RX \d{4}M\b|Radeon RX \d{4}S\b|Arc A\d{3}M\b|Arc Pro A\d{2}M\b|RX 590 GME/i;

function isSuitableForLocalLlm(gpu) {
  const releaseYear = Number(gpu.releaseDate?.slice(0, 4));
  const recentEnough = releaseYear >= 2020 || legacyExceptions.some(pattern => pattern.test(gpu.name));
  return Number(gpu.memorySize) >= 8
    && gpu.memoryType !== "System Shared"
    && Number(gpu.tdp) > 0
    && Number(gpu.memoryBandwidth) > 0
    && recentEnough
    && /PCIe/i.test(gpu.busInterface ?? "")
    && !excludedNames.test(gpu.name);
}

function vendorName(vendor) {
  if (vendor === "nvidia") return "NVIDIA";
  if (vendor === "amd") return "AMD";
  if (vendor === "intel") return "Intel";
  throw new Error(`Unsupported GPU vendor: ${vendor}`);
}

function segmentFor(name) {
  if (/Tesla|NVIDIA (?:A|H|L|B)\d|^(?:A\d|H\d|L\d|B\d)|Radeon Instinct|Data Center GPU/i.test(name)) return "datacenter";
  if (/Quadro|RTX A\d|RTX \d{4} Ada|RTX PRO|Radeon Pro|Radeon AI PRO|Arc Pro|T\d{3,4}/i.test(name)) return "workstation";
  return "consumer";
}

function inferredRecord(gpu) {
  const previous = existingByUpstreamId.get(gpu.id);
  const vendor = vendorName(gpu.vendor);
  const tdp = Number(gpu.tdp);
  const bandwidth = Number(gpu.memoryBandwidth);
  return {
    id: previous?.id ?? gpu.id,
    upstreamId: gpu.id,
    name: gpu.name,
    vendor,
    segment: segmentFor(gpu.name),
    architecture: gpu.architecture ?? "Unknown",
    releaseDate: gpu.releaseDate,
    vramGb: Number(gpu.memorySize),
    memoryType: gpu.memoryType ?? "Unknown",
    memoryBandwidthGbps: bandwidth,
    maxBoardWatts: tdp,
    llmInferenceWatts: previous?.llmInferenceWatts ?? Math.min(tdp, Math.max(25, Math.round(tdp * 0.62))),
    bus: gpu.busInterface,
    relativeScore: previous?.relativeScore ?? Math.max(5, Math.min(200, Math.round(bandwidth / 12))),
    estimatedPriceCzk: previous?.estimatedPriceCzk ?? null,
    market: previous?.market ?? "unknown",
    prevalence: previous?.prevalence ?? "catalog",
    specUrl: gpu.url,
    notes: previous?.notes ?? {
      en: "Imported catalog entry; verify runtime and driver support before purchase",
      cs: "Importovaná položka katalogu; před nákupem ověř podporu runtime a ovladače",
    },
  };
}

const prevalenceRank = { widelyUsed: 0, notable: 1, specialist: 2, catalog: 3, legacy: 4 };
const hardware = upstream.some(gpu => gpu.id === arcProB70.id) ? upstream : [...upstream, arcProB70];
const records = hardware
  .filter(isSuitableForLocalLlm)
  .map(inferredRecord)
  .sort((a, b) =>
    prevalenceRank[a.prevalence] - prevalenceRank[b.prevalence]
    || b.releaseDate.localeCompare(a.releaseDate)
    || a.name.localeCompare(b.name)
  );

const countsByVendor = Object.fromEntries(["NVIDIA", "AMD", "Intel"].map(vendor => [vendor, records.filter(gpu => gpu.vendor === vendor).length]));
const catalog = {
  schemaVersion: 2,
  generatedAt: new Date().toISOString().slice(0, 10),
  priceEstimatesReviewedAt: existingCatalog.priceEstimatesReviewedAt,
  scope: "Discrete PCIe GPUs suitable for local LLM inference, with at least 8 GB dedicated VRAM and modern runtime potential.",
  upstream: {
    name: "RightNow GPU Database",
    url: "https://github.com/RightNow-AI/RightNow-GPU-Database",
    revision: upstreamRevision,
    license: "Apache-2.0",
    dataUrl: `https://github.com/RightNow-AI/RightNow-GPU-Database/blob/${upstreamRevision}/data/all-gpus.json`,
  },
  filters: {
    minimumVramGb: 8,
    minimumReleaseYear: 2020,
    requiredBus: "PCIe",
    legacyExceptions: legacyExceptions.map(pattern => pattern.source),
    excludedClasses: ["mobile", "embedded", "integrated", "mining", "OEM/prototype", "duplicate silicon variants"],
  },
  counts: { total: records.length, byVendor: countsByVendor },
  methodology: {
    hardwareFields: "Specifications are normalized from the pinned upstream dataset or supplemented from the vendor specification linked in the record.",
    prevalence: "Editorial tiers exist only for manually reviewed cards. Other suitable records use the neutral catalog tier; no shipment or installation telemetry is claimed.",
    inferredFields: "For records without a manual override, interactive LLM power is estimated at 62% of board power and relative performance from memory bandwidth. These are discovery estimates, not benchmarks.",
    plannerFields: "Prices are present only for manually reviewed cards. Unknown prices remain null and are excluded from purchase recommendations rather than guessed.",
  },
  gpus: records,
};

await writeFile(outputPath, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`Wrote ${records.length} GPUs to ${outputPath}: ${JSON.stringify(countsByVendor)}`);
