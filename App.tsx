import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Layout from './components/Layout';
import ImageUploader from './components/ImageUploader';
import PromptPanel from './components/PromptPanel';
import Gallery from './components/Gallery';
import EditModal from './components/EditModal';
import LoginPage from './components/LoginPage';
import AdminPage from './components/AdminPage';
import HistoryPanel from './components/HistoryPanel';
import CharacterMemoryBadge from './components/CharacterMemoryBadge';
import WelcomeDashboard from './components/WelcomeDashboard';
import { useAuth } from './contexts/AuthContext';
import { useTheme } from './contexts/ThemeContext';
import {
  DEFAULT_GLOBAL_PROMPT,
  DEFAULT_POSES,
  DEFAULT_QUALITY,
  DEFAULT_STYLE_PRESET,
  DEFAULT_NEGATIVE_PROMPT,
  DEFAULT_OUTPUT_COUNT,
  DEFAULT_MODEL,
} from './constants';
import {
  UploadedImage,
  PoseDefinition,
  GlobalSettings,
  GeneratedImage,
  Project,
  GenerationMemory,
} from './types';
import {
  generateFashionImage,
  extractMemoryProfile,
  checkApiKey,
  openApiKeySelector,
  generatePoseIdeas,
  validateApiKey,
} from './services/geminiService';
import { Key, Wand2, ArrowRight, History, LogOut, User, Settings, Sparkles } from 'lucide-react';
import JSZip from 'jszip';
import FileSaver from 'file-saver';
import { Toasts, useToasts } from './components/Toasts';
import {
  createProjectInFirestore,
  saveGenerationToFirestore,
  getProjectGenerations,
  saveCharacterContextToFirestore,
  saveMemoryProfileToFirestore,
  getMemoryProfileFromFirestore,
} from './firebase/firestore';
import { uploadImage, uploadCharacterReference } from './firebase/storage';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const App: React.FC = () => {
  const { user, firebaseUser, isAuthenticated, isLoading: authLoading, isAdmin, logout } = useAuth();
  useTheme();
  const { toasts, addToast, removeToast } = useToasts();

  // View routing: 'login' | 'app' | 'admin'
  const [view, setView] = useState<'login' | 'app' | 'admin'>('login');

  // Auth / API Key
  const [apiKeySet, setApiKeySet] = useState(false);
  const [apiKey, setApiKey] = useState('');

  // Project State
  const [currentProject, setCurrentProject] = useState<Project | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // Image Uploads
  const [frontImage, setFrontImage] = useState<UploadedImage | null>(null);
  const [backImage, setBackImage] = useState<UploadedImage | null>(null);

  // Settings
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>({
    quality: DEFAULT_QUALITY,
    globalPrompt: DEFAULT_GLOBAL_PROMPT,
    negativePrompt: DEFAULT_NEGATIVE_PROMPT,
    stylePreset: DEFAULT_STYLE_PRESET,
    outputCount: DEFAULT_OUTPUT_COUNT,
    model: DEFAULT_MODEL,
  });
  const [poses, setPoses] = useState<PoseDefinition[]>(DEFAULT_POSES);
  const [sku, setSku] = useState("");

  // Generation State
  const [generatedImages, setGeneratedImages] = useState<GeneratedImage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [editingImage, setEditingImage] = useState<GeneratedImage | null>(null);
  // recentKey increments to force WelcomeDashboard stats to refresh after a batch completes
  const [recentKey, setRecentKey] = useState(0);

  // Character Memory
  const [characterMemoryEnabled, setCharacterMemoryEnabled] = useState(true);
  const [characterReferenceBase64, setCharacterReferenceBase64] = useState<string | null>(null);
  const [memoryProfile, setMemoryProfile] = useState<GenerationMemory | null>(null);
  const hasSavedCharacterRef = React.useRef(false);

  // Sync view with auth state
  useEffect(() => {
    if (!authLoading) {
      setView(isAuthenticated ? 'app' : 'login');
    }
  }, [authLoading, isAuthenticated]);

  // Initial API Key check
  useEffect(() => {
    if (view === 'app') {
      checkApiKey().then(setApiKeySet);
    }
  }, [view]);

  // Runtime API key override
  const handleApiKeyChange = useCallback((key: string) => {
    setApiKey(key.trim());
    if (key.trim().startsWith('AIza') && key.trim().length > 30) {
      setApiKeySet(true);
    }
  }, []);

  const handleApiKeySelection = useCallback(async () => {
    await openApiKeySelector();
    setApiKeySet(true);
  }, []);

  // Create project on first generate
  const ensureProject = useCallback(async (): Promise<Project | null> => {
    if (currentProject) return currentProject;
    if (!firebaseUser) {
      addToast('Authentication required. Please log in again.', 'error');
      return null;
    }
    if (!sku.trim()) {
      addToast('Please enter a SKU before generating.', 'warning');
      return null;
    }
    try {
      const project = await createProjectInFirestore(firebaseUser.uid, {
        sku,
        globalPrompt: globalSettings.globalPrompt,
        stylePreset: globalSettings.stylePreset,
        quality: globalSettings.quality,
        negativePrompt: globalSettings.negativePrompt,
      });
      setCurrentProject(project);
      addToast(`Project "${sku}" created`, 'success');
      return project;
    } catch (err) {
      console.error('Project creation error:', err);
      addToast('Failed to create project. Check Firebase connection.', 'error');
      return null;
    }
  }, [currentProject, firebaseUser, sku, globalSettings, addToast]);

  const handleAutoGeneratePoses = useCallback(async () => {
    if (!frontImage) return;
    try {
      const generatedPrompts = await generatePoseIdeas(frontImage.base64);
      setPoses(prev => prev.map((pose, index) => {
        if (index < generatedPrompts.length) {
          return { ...pose, prompt: generatedPrompts[index] };
        }
        return pose;
      }));
      addToast('Poses auto-generated successfully', 'success');
    } catch (error) {
      console.error("Failed to auto-generate poses", error);
      const message = error instanceof Error ? error.message : "Could not auto-generate poses.";
      addToast(message, 'error');
    }
  }, [frontImage, addToast]);

  const handlePosesChange = useCallback((newPoses: PoseDefinition[]) => {
    setPoses(newPoses);
    const enabledCount = newPoses.filter(p => p.enabled).length;
    setGlobalSettings(prev => ({ ...prev, outputCount: enabledCount }));
  }, []);

  // Generation with character memory support
  const generateSingleImage = useCallback(async (pose: PoseDefinition) => {
    if (!frontImage) return null;

    const augmentedGlobalPrompt = `${globalSettings.stylePreset} Aesthetic. ${globalSettings.globalPrompt}`;

    try {
      const result = await generateFashionImage({
        frontImageBase64: frontImage.base64,
        backImageBase64: backImage?.base64,
        globalPrompt: augmentedGlobalPrompt,
        negativePrompt: globalSettings.negativePrompt,
        posePrompt: pose.prompt,
        quality: globalSettings.quality,
        model: globalSettings.model,
        apiKey: apiKey || undefined,
        characterReferenceBase64: characterReferenceBase64 || undefined,
        memoryProfile: memoryProfile || undefined,
      });
      return result;
    } catch (error) {
      console.error(error);
      throw error;
    }
  }, [frontImage, backImage, globalSettings, characterReferenceBase64, memoryProfile, apiKey]);

  // Save generation to Firestore + Storage
  const persistGeneration = useCallback(async (
    project: Project,
    pose: PoseDefinition,
    imageBase64: string,
    usage?: GeneratedImage['usage']
  ) => {
    try {
      const imageUrl = await uploadImage(imageBase64, `projects/${project.id}`);
      await saveGenerationToFirestore({
        projectId: project.id,
        userId: firebaseUser?.uid || '',
        poseId: pose.id,
        posePrompt: pose.prompt,
        imageFilename: imageUrl,
        globalPrompt: globalSettings.globalPrompt,
        stylePreset: globalSettings.stylePreset,
        quality: globalSettings.quality,
        usagePromptTokens: usage?.promptTokens,
        usageResponseTokens: usage?.responseTokens,
        usageTotalTokens: usage?.totalTokens,
        usageCost: usage?.estimatedCost,
      });
      return imageUrl;
    } catch (err) {
      console.error('Failed to persist generation:', err);
      return null;
    }
  }, [firebaseUser, globalSettings]);

  // Extract and save memory profile
  const extractAndSaveMemory = useCallback(async (project: Project, imageBase64: string) => {
    try {
      addToast('Analyzing generation for memory profile...', 'info');
      const extracted = await extractMemoryProfile(imageBase64, globalSettings.globalPrompt);
      setMemoryProfile(extracted);

      // Save to Firestore
      if (firebaseUser) {
        await saveMemoryProfileToFirestore(project.id, firebaseUser.uid, extracted);
      }

      addToast('Memory profile created — consistency locked', 'success');
      return extracted;
    } catch (err) {
      console.error('Memory extraction failed:', err);
      addToast('Memory extraction failed, using prompt fallback', 'warning');
      const fallback: GenerationMemory = {
        modelFace: globalSettings.globalPrompt,
        footwear: '',
        productDetails: '',
        background: 'Clean studio background',
        lighting: 'Soft studio lighting',
        fullDescription: globalSettings.globalPrompt,
      };
      setMemoryProfile(fallback);
      return fallback;
    }
  }, [globalSettings.globalPrompt, firebaseUser, addToast]);

  // Save character context
  const persistCharacterContext = useCallback(async (project: Project, imageBase64: string) => {
    if (!characterMemoryEnabled || hasSavedCharacterRef.current) return;
    try {
      const refUrl = await uploadCharacterReference(imageBase64, project.id);
      await saveCharacterContextToFirestore({
        projectId: project.id,
        userId: firebaseUser?.uid || '',
        referenceImageFilename: refUrl,
        description: `Character reference: ${globalSettings.globalPrompt}`,
      });
      hasSavedCharacterRef.current = true;
    } catch (err) {
      console.error('Failed to save character context:', err);
    }
  }, [characterMemoryEnabled, firebaseUser, globalSettings.globalPrompt]);

  // Batch generation
  const startBatchGeneration = useCallback(async () => {
    console.log('[Generation] Starting batch generation...', { frontImage: !!frontImage, firebaseUser: !!firebaseUser, apiKeySet });
    addToast('Starting generation...', 'info');

    // Validate API key format before anything else
    const apiCheck = validateApiKey(apiKey);
    if (!apiCheck.valid) {
      addToast(apiCheck.message || 'API key is not configured.', 'error');
      console.error('[Generation] API key validation failed:', apiCheck.message);
      return;
    }
    console.log('[Generation] API key format valid. Proceeding to generation...');

    if (!frontImage) {
      addToast('Please upload a front reference image first.', 'warning');
      return;
    }
    if (!firebaseUser) {
      addToast('You must be logged in to generate images.', 'error');
      return;
    }

    const project = await ensureProject();
    if (!project) {
      console.error('[Generation] Project creation failed or returned null');
      return;
    }

    setIsGenerating(true);
    hasSavedCharacterRef.current = false;
    setMemoryProfile(null);

    // Live state trackers — solve stale-closure bug across loop iterations.
    // React state updates (setCharacterReferenceBase64, setMemoryProfile) are async
    // and don't propagate to a running loop. We track the live values here manually.
    let liveCharRef: string | null = characterReferenceBase64;
    let liveMemory: GenerationMemory | null = null; // always fresh per batch
    const augmentedGlobalPrompt = `${globalSettings.stylePreset} Aesthetic. ${globalSettings.globalPrompt}`;

    // Only generate enabled poses
    const posesToGenerate = poses.filter(p => p.enabled);

    if (posesToGenerate.length === 0) {
      addToast('No poses enabled. Enable at least one pose.', 'warning');
      setIsGenerating(false);
      return;
    }

    const baseId = Date.now();
    const newImages: GeneratedImage[] = posesToGenerate.map((pose, index) => ({
      id: baseId + index,
      poseId: pose.id,
      imageUrl: null,
      status: 'loading',
      posePrompt: pose.prompt
    }));

    setGeneratedImages(newImages);
    addToast(`Starting ${posesToGenerate.length} image generations...`, 'info');

    const results = [...newImages];

    for (let i = 0; i < results.length; i++) {
      if (i > 0) {
        addToast(`Waiting 15s before next generation (rate limit)...`, 'info');
        await sleep(15000);
      }

      const img = results[i];
      const poseDef = poses.find(p => p.id === img.poseId);
      if (!poseDef) continue;

      console.log(`[Generation] Generating pose ${poseDef.id}: ${poseDef.label}`, {
        hasCharRef: !!liveCharRef,
        hasMemory: !!liveMemory,
      });

      try {
        // Call generateFashionImage directly with live vars — this avoids the stale
        // closure problem where generateSingleImage captures null characterRef/memory.
        const result = await generateFashionImage({
          frontImageBase64: frontImage.base64,
          backImageBase64: backImage?.base64,
          globalPrompt: augmentedGlobalPrompt,
          negativePrompt: globalSettings.negativePrompt,
          posePrompt: poseDef.prompt,
          quality: globalSettings.quality,
          model: globalSettings.model,
          apiKey: apiKey || undefined,
          characterReferenceBase64: liveCharRef || undefined,
          memoryProfile: liveMemory || undefined,
        });

        if (result) {
          const imageUrl = await persistGeneration(project, poseDef, result.imageUrl, result.usage);

          results[i] = {
            ...img,
            status: 'success',
            imageUrl: imageUrl || result.imageUrl,
            usage: result.usage
          };

          // First success: lock character reference + extract memory
          if (!liveCharRef) {
            liveCharRef = result.imageUrl;
            setCharacterReferenceBase64(result.imageUrl);

            // Extract memory and store in liveMemory immediately so all subsequent
            // poses (2, 3, 4, 5...) receive the correct character profile
            const extracted = await extractAndSaveMemory(project, result.imageUrl);
            if (extracted) liveMemory = extracted;

            // Persist visual character reference to Firestore
            await persistCharacterContext(project, result.imageUrl);
          }
        } else {
          throw new Error("No result returned from AI model");
        }
        setGeneratedImages([...results]);
      } catch (error: unknown) {
        console.error(`[Generation] Pose ${poseDef.id} failed:`, error);
        const errMsg = error instanceof Error ? error.message : "Failed";
        results[i] = { ...img, status: 'error', error: errMsg };
        setGeneratedImages([...results]);
        addToast(`Pose ${poseDef.label} failed: ${errMsg}`, 'error');
      }
    }

    setIsGenerating(false);
    const successCount = results.filter(r => r.status === 'success').length;
    if (successCount > 0) {
      addToast(`Generated ${successCount} of ${results.length} images`, 'success');
      setRecentKey(k => k + 1); // refresh WelcomeDashboard stats
    } else {
      addToast('All generations failed. Check console for details.', 'error');
    }
  }, [frontImage, backImage, poses, globalSettings, apiKey, characterReferenceBase64, firebaseUser, apiKeySet, ensureProject, persistGeneration, extractAndSaveMemory, persistCharacterContext, addToast]);

  // Regenerate single
  const handleRegenerateSingle = useCallback(async (imageToRegen: GeneratedImage) => {
    if (!frontImage) return;

    setGeneratedImages(prev => prev.map(img =>
      img.id === imageToRegen.id ? { ...img, status: 'loading', error: undefined } : img
    ));

    const poseDef = poses.find(p => p.id === imageToRegen.poseId);
    if (!poseDef) return;

    try {
      const result = await generateSingleImage(poseDef);
      if (result) {
        const project = currentProject || await ensureProject();
        const imageUrl = project ? await persistGeneration(project, poseDef, result.imageUrl, result.usage) : null;

        setGeneratedImages(prev => prev.map(img =>
          img.id === imageToRegen.id ? {
            ...img,
            status: 'success',
            imageUrl: imageUrl || result.imageUrl,
            usage: result.usage
          } : img
        ));
        addToast('Image regenerated successfully', 'success');
      }
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : "Failed";
      setGeneratedImages(prev => prev.map(img =>
        img.id === imageToRegen.id ? { ...img, status: 'error', error: errMsg } : img
      ));
      addToast(`Regeneration failed: ${errMsg}`, 'error');
    }
  }, [frontImage, poses, generateSingleImage, currentProject, ensureProject, persistGeneration, addToast]);

  // Edit
  const updateEditedImage = useCallback((id: number, newUrl: string) => {
    setGeneratedImages(prev => prev.map(img =>
      img.id === id ? { ...img, imageUrl: newUrl, status: 'success' as const } : img
    ));
    addToast('Image updated successfully', 'success');
  }, [addToast]);

  // Download all
  const handleDownloadAll = useCallback(async () => {
    const successfulImages = generatedImages.filter(img => img.status === 'success' && img.imageUrl);
    if (successfulImages.length === 0) {
      addToast('No images to download', 'warning');
      return;
    }

    const zip = new JSZip();
    const folderName = sku ? sku : "catalog-photoshoot";
    const folder = zip.folder(folderName);

    successfulImages.forEach((img) => {
      if (img.imageUrl) {
        const base64Data = img.imageUrl.split(',')[1];
        if (base64Data) {
          folder?.file(`${folderName}-pose-${img.poseId}.png`, base64Data, { base64: true });
        }
      }
    });

    const content = await zip.generateAsync({ type: "blob" });
    FileSaver.saveAs(content, `${folderName}-${Date.now()}.zip`);
    addToast('ZIP download started', 'success');
  }, [generatedImages, sku, addToast]);

  // Load project from history
  const handleLoadProject = useCallback(async (project: Project) => {
    setCurrentProject(project);
    setSku(project.sku);
    setGlobalSettings({
      quality: project.quality as any,
      globalPrompt: project.globalPrompt,
      negativePrompt: '',
      stylePreset: project.stylePreset as any,
      outputCount: DEFAULT_OUTPUT_COUNT,
      model: (project as any).model || DEFAULT_MODEL,
    });

    try {
      const generations = await getProjectGenerations(project.id);
      if (generations.length > 0) {
        const loadedImages: GeneratedImage[] = generations.map((g, idx) => ({
          id: Date.now() + idx,
          poseId: g.poseId,
          imageUrl: g.imageFilename,
          status: 'success',
          posePrompt: g.posePrompt,
          usage: g.usageTotalTokens ? {
            promptTokens: g.usagePromptTokens || 0,
            responseTokens: g.usageResponseTokens || 0,
            totalTokens: g.usageTotalTokens,
            estimatedCost: g.usageCost || 0,
          } : undefined,
        }));
        setGeneratedImages(loadedImages);
      } else {
        setGeneratedImages([]);
      }

      // Load memory profile if exists
      const mem = await getMemoryProfileFromFirestore(project.id);
      if (mem) {
        setMemoryProfile(mem);
      }
    } catch {
      setGeneratedImages([]);
    }

    addToast(`Loaded project: ${project.sku || 'Untitled'}`, 'success');
  }, [addToast]);

  // Update memory profile
  const handleUpdateMemory = useCallback((updated: GenerationMemory) => {
    setMemoryProfile(updated);
    if (currentProject && firebaseUser) {
      saveMemoryProfileToFirestore(currentProject.id, firebaseUser.uid, updated);
    }
    addToast('Memory profile updated', 'success');
  }, [currentProject, firebaseUser, addToast]);

  // Reset memory
  const handleResetMemory = useCallback(() => {
    setMemoryProfile(null);
    setCharacterReferenceBase64(null);
    hasSavedCharacterRef.current = false;
    addToast('Memory profile reset', 'info');
  }, [addToast]);

  // Toggle character memory
  const handleToggleCharacterMemory = useCallback(() => {
    setCharacterMemoryEnabled(prev => {
      const next = !prev;
      if (!next) {
        setCharacterReferenceBase64(null);
        hasSavedCharacterRef.current = false;
      }
      addToast(next ? 'Character memory enabled' : 'Character memory disabled', 'info');
      return next;
    });
  }, [addToast]);

  // Remove images
  const handleRemoveFront = useCallback(() => setFrontImage(null), []);
  const handleRemoveBack = useCallback(() => setBackImage(null), []);

  const successCount = useMemo(() =>
    generatedImages.filter(i => i.status === 'success').length,
  [generatedImages]);

  // Start new project
  const handleNewProject = useCallback(() => {
    setCurrentProject(null);
    setSku('');
    setGeneratedImages([]);
    setFrontImage(null);
    setBackImage(null);
    setGlobalSettings({
      quality: DEFAULT_QUALITY,
      globalPrompt: DEFAULT_GLOBAL_PROMPT,
      negativePrompt: DEFAULT_NEGATIVE_PROMPT,
      stylePreset: DEFAULT_STYLE_PRESET,
      outputCount: DEFAULT_OUTPUT_COUNT,
      model: DEFAULT_MODEL,
    });
    setPoses(DEFAULT_POSES);
    setCharacterReferenceBase64(null);
    setMemoryProfile(null);
    hasSavedCharacterRef.current = false;
    addToast('New project started', 'success');
  }, [addToast]);

  // --- VIEWS ---

  if (view === 'login' || authLoading) {
    if (authLoading) {
      return (
        <div className="min-h-screen bg-[#faf8f5] flex items-center justify-center">
          <div className="w-8 h-8 border-[1.5px] border-[#e8e2d9] border-t-[#c9a96e] rounded-full animate-spin" />
        </div>
      );
    }
    return <LoginPage />;
  }

  if (view === 'admin') {
    return <AdminPage onBack={() => setView('app')} />;
  }

  // API Key gate
  if (!apiKeySet) {
    return (
      <Layout>
        <div className="flex flex-col items-center justify-center min-h-[80vh] text-center space-y-8 animate-in fade-in duration-700">
          <div className="p-12 bg-white border border-[#e8e2d9] max-w-lg w-full relative overflow-hidden shadow-2xl shadow-black/5">
            <div className="absolute top-0 left-0 w-full h-[2px] bg-[#c9a96e]"></div>
            <div className="mb-10 flex justify-center">
              <div className="bg-[#1a1a1a] text-[#c9a96e] w-16 h-16 flex items-center justify-center rounded-full shadow-xl">
                <Key size={22} />
              </div>
            </div>
            <div>
              <h2 className="text-2xl font-serif font-bold text-[#1a1a1a] mb-3 tracking-tight">Studio Access Required</h2>
              <p className="text-[#6b6560] text-sm leading-relaxed mb-10 font-light">
                Connect your Gemini API key to access the high-fidelity generation engine.
              </p>
            </div>
            <button
              onClick={handleApiKeySelection}
              className="w-full py-4 bg-[#1a1a1a] hover:bg-[#2a2a2a] text-white font-bold text-[10px] uppercase tracking-[0.2em] rounded-sm transition-all duration-500 flex items-center justify-center gap-3 hover:shadow-xl hover:shadow-black/10"
            >
              <Key size={14} /> Connect Key
            </button>
          </div>
        </div>
        <Toasts toasts={toasts} onRemove={removeToast} />
      </Layout>
    );
  }

  return (
    <Layout>
      {/* Top Bar */}
      <div className="flex items-center justify-between mb-10 pb-5 border-b border-[#e8e2d9]">
        <div className="flex items-center gap-3">
          {currentProject && (
            <div className="flex items-center gap-2.5 bg-white px-4 py-2 rounded-full border border-[#e8e2d9] shadow-sm">
              <div className="w-1.5 h-1.5 rounded-full bg-[#c9a96e]" />
              <span className="text-[10px] font-black text-[#a8a29e] uppercase tracking-[0.15em]">Project</span>
              <span className="text-xs font-bold text-[#2a2a2a] tracking-wide">{currentProject.sku || 'Untitled'}</span>
            </div>
          )}
          <CharacterMemoryBadge
            isActive={characterMemoryEnabled}
            hasReference={!!characterReferenceBase64}
            onToggle={handleToggleCharacterMemory}
            onReset={handleResetMemory}
          />
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setHistoryOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-white border border-[#e8e2d9] rounded-full text-[10px] font-black text-[#6b6560] uppercase tracking-[0.15em] hover:border-[#c9a96e]/40 hover:shadow-md transition-all duration-300"
            type="button"
          >
            <History size={13} /> History
          </button>
          <button
            onClick={handleNewProject}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#1a1a1a] text-white rounded-full text-[10px] font-black uppercase tracking-[0.15em] hover:bg-[#2a2a2a] hover:shadow-lg transition-all duration-300"
            type="button"
          >
            <Sparkles size={13} /> New Project
          </button>
          <div className="flex items-center gap-2">
            <Key size={12} className="text-[#a8a29e]" />
            <input
              type="password"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => handleApiKeyChange(e.target.value)}
              placeholder="Paste Gemini API Key"
              className="w-40 text-[10px] font-bold text-[#2a2a2a] bg-transparent border-none outline-none placeholder-[#c4bdb5]"
            />
            {apiKey && (
              <span className="text-[8px] font-black text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full uppercase">Active</span>
            )}
          </div>

          {/* User pill + Admin badge */}
          <div className="flex items-center gap-2 bg-white pl-3 pr-1.5 py-1.5 rounded-full border border-[#e8e2d9] shadow-sm">
            <div className="w-5 h-5 rounded-full bg-[#f5f0eb] flex items-center justify-center flex-shrink-0">
              <User size={10} className="text-[#a8a29e]" />
            </div>
            <span className="text-[10px] font-black text-[#6b6560] uppercase tracking-[0.15em] max-w-[130px] truncate">
              {user?.name || user?.email || firebaseUser?.email || 'User'}
            </span>
            {isAdmin && (
              <button
                onClick={() => setView('admin')}
                className="ml-1 flex items-center gap-1 px-2.5 py-1.5 bg-[#c9a96e] hover:bg-[#b8956a] text-[#0a0a0a] rounded-full text-[9px] font-black uppercase tracking-[0.12em] transition-all duration-200 shadow-sm hover:shadow-md"
                type="button"
                title="Open Admin Panel"
              >
                <Settings size={10} /> Admin
              </button>
            )}
          </div>

          <button
            onClick={logout}
            className="p-2.5 text-[#a8a29e] hover:text-[#c9a96e] transition-colors duration-300 rounded-full hover:bg-[#c9a96e]/5"
            title="Logout"
            aria-label="Logout"
            type="button"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">

        {/* LEFT COLUMN: STUDIO CONFIG */}
        <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-28">

          {/* Product Images */}
          <div className="grid grid-cols-2 gap-3">
            <div className="h-52">
              <ImageUploader
                label="Front Reference"
                type="front"
                required
                image={frontImage}
                onUpload={setFrontImage}
                onRemove={handleRemoveFront}
              />
            </div>
            <div className="h-52">
              <ImageUploader
                label="Back Reference"
                type="back"
                image={backImage}
                onUpload={setBackImage}
                onRemove={handleRemoveBack}
              />
            </div>
          </div>

          {/* SKU Selection */}
          <div className="bg-white p-6 border border-[#e8e2d9] rounded-sm shadow-sm space-y-4">
            <label htmlFor="sku-input" className="text-[10px] font-black text-[#a8a29e] uppercase tracking-[0.2em] block">Stock Keeping Unit</label>
            <input
              id="sku-input"
              type="text"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="Enter SKU e.g. YTH-2024-DR-01"
              className="w-full bg-[#faf8f5] border border-[#e8e2d9] rounded-sm px-4 py-3.5 text-sm font-medium text-[#2a2a2a] placeholder-[#c4bdb5] focus:border-[#c9a96e] focus:ring-1 focus:ring-[#c9a96e]/20 transition-all duration-300 outline-none"
            />
          </div>

          {/* Prompt Panel */}
          <PromptPanel
            settings={globalSettings}
            poses={poses}
            onSettingsChange={setGlobalSettings}
            onPosesChange={handlePosesChange}
            onAutoGeneratePoses={handleAutoGeneratePoses}
            hasImage={!!frontImage}
            memoryProfile={memoryProfile}
            isMemoryLocked={!!memoryProfile}
            onUpdateMemory={handleUpdateMemory}
            onResetMemory={handleResetMemory}
          />

          {/* Action Area */}
          <div className="pt-2 space-y-4">
            <button
              onClick={startBatchGeneration}
              disabled={!frontImage || isGenerating}
              className={`w-full py-5 text-[10px] font-black uppercase tracking-[0.2em] rounded-sm flex items-center justify-center gap-3 transition-all duration-500 ${
                !frontImage || isGenerating
                  ? 'bg-[#f0ece6] text-[#c4bdb5] cursor-not-allowed'
                  : 'bg-[#1a1a1a] text-white hover:bg-[#2a2a2a] shadow-xl shadow-black/8 hover:shadow-2xl hover:shadow-black/15 hover:-translate-y-0.5'
              }`}
              type="button"
            >
              {isGenerating ? (
                <>
                  <Wand2 className="animate-spin" size={15} /> Processing Assets...
                </>
              ) : (
                <>
                  <Sparkles size={15} /> Generate Catalog <ArrowRight size={15} />
                </>
              )}
            </button>
            <p className="text-center text-[10px] text-[#a8a29e] font-medium uppercase tracking-[0.12em]">
              {poses.filter(p => p.enabled).length} shots configured • Est. {Math.ceil(poses.filter(p => p.enabled).length * 0.75)}-{poses.filter(p => p.enabled).length} mins
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN: RESULTS or RECENT FEED */}
        <div className="lg:col-span-8 min-h-[800px]">
          {generatedImages.length > 0 ? (
            <Gallery
              images={generatedImages}
              sku={sku}
              onEdit={setEditingImage}
              onRegenerate={handleRegenerateSingle}
              onDownloadAll={handleDownloadAll}
              successCount={successCount}
            />
          ) : (
            <WelcomeDashboard
              key={recentKey}
              userId={firebaseUser?.uid || ''}
              userName={user?.name || firebaseUser?.email || undefined}
            />
          )}
        </div>
      </div>

      {/* Modals */}
      {editingImage && (
        <EditModal
          image={editingImage}
          onClose={() => setEditingImage(null)}
          onUpdateImage={updateEditedImage}
        />
      )}

      {/* History Panel */}
      <HistoryPanel
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onLoadProject={handleLoadProject}
        currentProjectId={currentProject?.id}
      />

      <Toasts toasts={toasts} onRemove={removeToast} />
    </Layout>
  );
};

export default App;
