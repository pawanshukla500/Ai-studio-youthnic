export enum OutputQuality {
  Q_2K = '2K',
  Q_4K = '4K'
}

export type StylePreset = 'Minimal Catalog' | 'High Fashion' | 'Ethnic Wear' | 'Casual Wear' | 'Streetwear';

export type GenerationModel =
  | 'gemini-3.1-flash-image-preview'
  | 'gemini-3-pro-image-preview'
  | 'gemini-2.5-flash-image'
  | 'imagen-4.0-generate-001';

export interface PoseDefinition {
  id: number;
  label: string;
  prompt: string;
  enabled: boolean;
}

export interface TokenUsage {
  promptTokens: number;
  responseTokens: number;
  totalTokens: number;
  estimatedCost: number;
}

export interface GeneratedImage {
  id: number;
  poseId: number;
  imageUrl: string | null;
  status: 'idle' | 'loading' | 'success' | 'error';
  error?: string;
  posePrompt: string;
  usage?: TokenUsage;
}

export interface UploadedImage {
  file: File;
  previewUrl: string;
  base64: string;
  type: 'front' | 'back';
}

export interface GlobalSettings {
  quality: OutputQuality;
  globalPrompt: string;
  negativePrompt: string;
  stylePreset: StylePreset;
  outputCount: number;
  model: GenerationModel;
}

export interface ModelInfo {
  id: GenerationModel;
  label: string;
  modelId: string;            // display model ID (e.g. "gemini-3.1-flash-image-preview")
  description: string;
  costPerImage: string;       // kept for backwards compat
  imageOutputCost: string;    // cost per generated image (e.g. "$0.0672")
  textInputCost?: string;     // text input $/1M tokens
  textOutputCost?: string;    // text output $/1M tokens
  imageInputCost?: string;    // image input cost per image
  speed: string;
  quality: string;
  freeTier: boolean;
  knowledgeCutoff?: string;   // e.g. "Jan 2025"
  releaseDate?: string;       // e.g. "Feb 26, 2026"
  modelFamily: 'gemini' | 'imagen';
  supportsImageInput: boolean; // whether model accepts reference images
}

export interface GenerationMemory {
  modelFace: string;
  footwear: string;
  productDetails: string;
  background: string;
  lighting: string;
  fullDescription: string;
}

export interface AiStudioWindow {
  aistudio?: {
    hasSelectedApiKey: () => Promise<boolean>;
    openSelectKey: () => Promise<void>;
  };
}

// Auth & Memory Types
export interface User {
  id: string;
  username: string;
  createdAt: string;
}

export interface Project {
  id: string;
  userId: string;
  sku: string;
  globalPrompt: string;
  stylePreset: string;
  quality: string;
  frontImageName?: string;
  backImageName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GenerationRecord {
  id: string;
  projectId: string;
  userId: string;
  poseId: number;
  posePrompt: string;
  imageFilename: string;
  globalPrompt: string;
  stylePreset: string;
  quality: string;
  usagePromptTokens?: number;
  usageResponseTokens?: number;
  usageTotalTokens?: number;
  usageCost?: number;
  createdAt: string;
}

export interface CharacterContext {
  id: string;
  projectId: string;
  userId: string;
  referenceImageFilename: string;
  description: string;
  createdAt: string;
}

declare global {
  interface Window extends AiStudioWindow {}
  const google: unknown;
  const gapi: unknown;
}
