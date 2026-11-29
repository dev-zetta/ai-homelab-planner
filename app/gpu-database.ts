import gpuCatalog from "../data/gpus.json";
import type { Locale } from "./locales";

export type GpuVendor = "NVIDIA" | "AMD" | "Intel";
export type GpuPrevalence = "widelyUsed" | "notable" | "specialist" | "catalog" | "legacy";
export type GpuSegment = "consumer" | "workstation" | "datacenter";

export type Gpu = {
  id: string;
  upstreamId: string;
  name: string;
  vendor: GpuVendor;
  segment: GpuSegment;
  architecture: string;
  releaseDate: string;
  vram: number;
  memoryType: string;
  memoryBandwidthGbps: number;
  llmWatts: number;
  maxWatts: number;
  price: number | null;
  market: "new" | "used" | "unknown";
  score: number;
  bus: string;
  prevalence: GpuPrevalence;
  specUrl: string;
  note: Record<Locale, string>;
};

export const gpuDatabaseMeta = gpuCatalog.upstream;
export const gpuPriceSnapshotDate = gpuCatalog.priceEstimatesReviewedAt;

export const gpuDatabase: Gpu[] = gpuCatalog.gpus.map(gpu => ({
  id: gpu.id,
  upstreamId: gpu.upstreamId,
  name: gpu.name,
  vendor: gpu.vendor as GpuVendor,
  segment: gpu.segment as GpuSegment,
  architecture: gpu.architecture,
  releaseDate: gpu.releaseDate,
  vram: gpu.vramGb,
  memoryType: gpu.memoryType,
  memoryBandwidthGbps: gpu.memoryBandwidthGbps,
  llmWatts: gpu.llmInferenceWatts,
  maxWatts: gpu.maxBoardWatts,
  price: gpu.estimatedPriceCzk,
  market: gpu.market as Gpu["market"],
  score: gpu.relativeScore,
  bus: gpu.bus,
  prevalence: gpu.prevalence as GpuPrevalence,
  specUrl: gpu.specUrl,
  note: gpu.notes,
}));
