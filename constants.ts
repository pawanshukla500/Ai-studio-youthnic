import { PoseDefinition, OutputQuality, StylePreset, GenerationModel, ModelInfo } from './types';

export const STYLE_PRESETS: StylePreset[] = [
  'Minimal Catalog',
  'High Fashion',
  'Ethnic Wear',
  'Casual Wear',
  'Streetwear'
];

export const DEFAULT_POSES: PoseDefinition[] = [
  { id: 1, label: "Front View", prompt: "Full body front view, standing natural, looking at camera, showcasing the complete outfit clearly.", enabled: true },
  { id: 2, label: "Side Profile", prompt: "Side profile view, standing straight, highlighting the silhouette and fabric drape.", enabled: true },
  { id: 3, label: "Back View", prompt: "Back view pose, looking over shoulder, showcasing back details of the garment.", enabled: true },
  { id: 4, label: "Sitting", prompt: "Sitting pose on a minimal stool or chair, relaxed but elegant posture.", enabled: true },
  { id: 5, label: "Detail Close-up", prompt: "Close-up detail shot, focusing on fabric texture, prints, or specific design elements.", enabled: true },
];

export const DEFAULT_GLOBAL_PROMPT = "Tall scandinavian model, blonde hair, minimalist makeup, soft studio lighting.";
export const DEFAULT_NEGATIVE_PROMPT = "";

export const DEFAULT_QUALITY = OutputQuality.Q_2K;
export const DEFAULT_STYLE_PRESET: StylePreset = 'Minimal Catalog';
export const DEFAULT_OUTPUT_COUNT = 5;
export const DEFAULT_MODEL: GenerationModel = 'gemini-3-pro-image-preview';

export const GENERATION_MODELS: ModelInfo[] = [
  {
    id: 'gemini-3.1-flash-image-preview',
    label: 'Nano Banana 2',
    modelId: 'gemini-3.1-flash-image-preview',
    description: 'Pro-level visual intelligence with Flash-speed efficiency and reality-grounded generation.',
    costPerImage: '$0.0672',
    imageOutputCost: '$0.0672',
    textInputCost: '$0.50 / 1M',
    textOutputCost: '$3.00 / 1M',
    imageInputCost: '$0.50',
    speed: '3–5s',
    quality: 'Excellent',
    freeTier: false,
    knowledgeCutoff: 'Jan 2025',
    releaseDate: 'Feb 26, 2026',
    modelFamily: 'gemini',
    supportsImageInput: true,
  },
  {
    id: 'gemini-3-pro-image-preview',
    label: 'Nano Banana Pro',
    modelId: 'gemini-3-pro-image-preview',
    description: 'State-of-the-art image generation and editing model. Highest fidelity for fashion.',
    costPerImage: '$0.134',
    imageOutputCost: '$0.134',
    textInputCost: '$2.00 / 1M',
    textOutputCost: '$12.00 / 1M',
    imageInputCost: '$2.00',
    speed: '8–12s',
    quality: 'Highest',
    freeTier: false,
    knowledgeCutoff: 'Jan 2025',
    releaseDate: 'Nov 20, 2025',
    modelFamily: 'gemini',
    supportsImageInput: true,
  },
  {
    id: 'gemini-2.5-flash-image',
    label: 'Nano Banana',
    modelId: 'gemini-2.5-flash-image',
    description: 'Our state-of-the-art image generation and editing model. Great for bulk workflows.',
    costPerImage: '$0.039',
    imageOutputCost: '$0.039',
    textInputCost: '$0.30 / 1M',
    textOutputCost: '$2.50 / 1M',
    imageInputCost: '$0.30',
    speed: '3–5s',
    quality: 'Good',
    freeTier: true,
    knowledgeCutoff: 'Jun 2025',
    releaseDate: 'Sep 30, 2025',
    modelFamily: 'gemini',
    supportsImageInput: true,
  },
  {
    id: 'imagen-4.0-generate-001',
    label: 'Imagen 4',
    modelId: 'imagen-4.0-generate-001',
    description: 'Our latest image generation model, with significantly better text rendering and better overall image quality.',
    costPerImage: '$0.04',
    imageOutputCost: '$0.04',
    textInputCost: undefined,
    textOutputCost: undefined,
    imageInputCost: undefined,
    speed: '4–8s',
    quality: 'Excellent',
    freeTier: false,
    knowledgeCutoff: 'Unknown',
    releaseDate: undefined,
    modelFamily: 'imagen',
    supportsImageInput: false,
  },
];
