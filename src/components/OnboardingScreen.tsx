import React, { useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { LanguageCode, Track } from '../types';
import { RaagLogo } from './RaagLogo';
import {
  checkAndroidAudioPermission,
  getAllDeviceAudio,
  isNativeAndroid,
  openAppSettings,
  requestAndroidAudioPermission,
} from '../utils/nativeAudioBridge';

interface OnboardingScreenProps {
  currentLanguage: LanguageCode;
  onSelectLanguage: (lang: LanguageCode) => void;
  onUseDemo: () => Promise<void> | void;
  onFilesSelected: (files: FileList | File[]) => Promise<void> | void;
  onCompleteNativeOnboarding: (tracks: Track[]) => Promise<void> | void;
}

const LANGUAGE_CARDS: ReadonlyArray<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'pa', label: 'ਪੰਜਾਬੀ' },
  { code: 'bn', label: 'বাংলা' },
  { code: 'mr', label: 'मराठी' },
  { code: 'ta', label: 'தமிழ்' },
];

const MusicFolderIllustration: React.FC = () => (
  <svg
    viewBox="0 0 180 156"
    className="w-40 h-36 sm:w-44 sm:h-40 select-none drop-shadow-[0_14px_28px_rgba(109,40,217,0.18)]"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="raagFolderFront" x1="20" y1="54" x2="152" y2="144" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#7C3AED" />
        <stop offset="100%" stopColor="#6D28D9" />
      </linearGradient>
    </defs>

    {/* Back lavender folder divider tab */}
    <path
      d="M 110 40 L 142 40 Q 152 40 152 50 L 152 120 Q 152 132 140 132 L 32 132 L 32 50 Z"
      fill="#C4B5FD"
    />

    {/* Floating soft lavender sleeve with purple ♫ note */}
    <rect x="38" y="14" width="90" height="72" rx="12" fill="#DDD6FE" />
    <path
      d="M 74 52 L 74 29 Q 74 26 77 25 L 98 21 Q 101 20 101 23 L 101 47"
      stroke="#6D28D9"
      strokeWidth="4.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <ellipse cx="68.5" cy="53" rx="6.5" ry="5" transform="rotate(-12 68.5 53)" fill="#6D28D9" />
    <ellipse cx="95.5" cy="48.5" rx="6.5" ry="5" transform="rotate(-12 95.5 48.5)" fill="#6D28D9" />

    {/* Main Royal Purple Folder Pocket */}
    <path
      d="M 16 48 Q 16 38 26 38 L 62 38 Q 70 38 75 45 L 80 52 L 146 52 Q 156 52 156 62 L 156 128 Q 156 140 144 140 L 28 140 Q 16 140 16 128 Z"
      fill="url(#raagFolderFront)"
    />

    {/* Centered Lavender-White Soundwave Bars across front */}
    {[
      [34, 96, 100],
      [43, 91, 105],
      [52, 85, 111],
      [61, 93, 103],
      [70, 81, 115],
      [79, 89, 107],
      [88, 72, 124],
      [97, 83, 113],
      [106, 92, 104],
      [115, 79, 117],
      [124, 88, 108],
      [133, 93, 103],
      [141, 96, 100],
    ].map(([x, y1, y2], idx) => (
      <line
        key={idx}
        x1={x}
        y1={y1}
        x2={x}
        y2={y2}
        stroke="#EDE9FE"
        strokeWidth="4"
        strokeLinecap="round"
        opacity={idx === 0 || idx === 12 ? 0.55 : idx % 2 === 0 ? 0.95 : 0.78}
      />
    ))}
  </svg>
);

const StepDots: React.FC<{ activeStep: 1 | 2 | 3 }> = ({ activeStep }) => (
  <div className="flex items-center justify-center gap-2" aria-label={`Step ${activeStep} of 3`}>
    {[1, 2, 3].map((step) => {
      const active = step === activeStep;
      return (
        <span
          key={step}
          className={`h-2 rounded-full transition-all duration-300 ${
            active ? 'w-5 bg-[#6D28D9]' : 'w-2 bg-[#D8D4E8]'
          }`}
        />
      );
    })}
  </div>
);

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  currentLanguage,
  onSelectLanguage,
  onUseDemo,
  onFilesSelected,
  onCompleteNativeOnboarding,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isRequesting, setIsRequesting] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [isPermanentlyDenied, setIsPermanentlyDenied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasAutoTriggeredStep3Ref = useRef(false);

  const handleLanguagePick = (code: LanguageCode) => {
    try {
      localStorage.setItem('raag_language', code);
    } catch {
      // ignore storage quota errors
    }
    onSelectLanguage(code);
  };

  // Trigger ONLY Audio/Storage permission (NEVER POST_NOTIFICATIONS)
  const triggerAudioAccessOnly = async (fromAutoEntry = false) => {
    if (isNativeAndroid()) {
      setIsRequesting(true);
      try {
        if (!fromAutoEntry && isPermanentlyDenied) {
          setIsRequesting(false);
          await openAppSettings();
          return;
        }

        const perm = await requestAndroidAudioPermission();
        if (perm.granted || perm.status === 'granted') {
          let scanned: Track[] = [];
          try {
            scanned = await getAllDeviceAudio();
          } catch (e) {
            console.warn('Step 3 audio scan warning:', e);
          }
          try {
            localStorage.setItem('raag_onboarding_done', 'true');
          } catch {
            // ignore
          }
          await onCompleteNativeOnboarding(scanned);
          return;
        }

        setPermissionDenied(true);
        if (perm.status === 'never_ask_again') {
          setIsPermanentlyDenied(true);
        }
      } catch (err) {
        console.warn('Step 3 audio permission error:', err);
        setPermissionDenied(true);
      } finally {
        setIsRequesting(false);
      }
      return;
    }

    // Browser / Web fallback: only open picker when explicitly tapped by user
    if (fromAutoEntry) return;

    if ('showDirectoryPicker' in window) {
      try {
        setIsRequesting(true);
        const dirHandle = await (
          window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
        ).showDirectoryPicker();
        const files: File[] = [];

        async function scanDir(handle: FileSystemDirectoryHandle) {
          // @ts-expect-error webkit directory iterator
          for await (const entry of handle.values()) {
            if (entry.kind === 'file') {
              const f = await entry.getFile();
              if (/\.(mp3|wav|flac|m4a|ogg|aac|opus)$/i.test(f.name)) {
                files.push(f);
              }
            } else if (entry.kind === 'directory') {
              await scanDir(entry);
            }
          }
        }

        await scanDir(dirHandle);
        if (files.length > 0) {
          localStorage.setItem('raag_onboarding_done', 'true');
          await onFilesSelected(files);
          return;
        }
        setPermissionDenied(true);
      } catch {
        setPermissionDenied(true);
      } finally {
        setIsRequesting(false);
      }
      return;
    }

    fileInputRef.current?.click();
  };

  // Automatic 350ms Audio/Storage permission prompt upon entering Step 3 on Android
  useEffect(() => {
    if (step !== 3 || hasAutoTriggeredStep3Ref.current) return;
    hasAutoTriggeredStep3Ref.current = true;
    const timer = window.setTimeout(() => {
      triggerAudioAccessOnly(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [step]);

  // Resume listener on Step 3 if user grants permission inside Android App Info Settings
  useEffect(() => {
    if (step !== 3 || !isNativeAndroid()) return;
    let active = true;
    const subPromise = CapApp.addListener('appStateChange', async (state) => {
      if (state.isActive && active) {
        try {
          const check = await checkAndroidAudioPermission();
          if (check.granted) {
            setIsRequesting(true);
            const scanned = await getAllDeviceAudio().catch(() => [] as Track[]);
            localStorage.setItem('raag_onboarding_done', 'true');
            await onCompleteNativeOnboarding(scanned);
          }
        } catch {
          // ignore
        } finally {
          setIsRequesting(false);
        }
      }
    });
    return () => {
      active = false;
      subPromise.then((h) => h.remove()).catch(() => {});
    };
  }, [step]);

  const handleWebFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      localStorage.setItem('raag_onboarding_done', 'true');
      await onFilesSelected(files);
    } else {
      setPermissionDenied(true);
    }
  };

  const handleSkipWithDemo = async () => {
    try {
      localStorage.setItem('raag_onboarding_done', 'true');
    } catch {
      // ignore
    }
    await onUseDemo();
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#F8F7FC] text-[#1E103C] flex flex-col justify-between px-6 pt-[calc(env(safe-area-inset-top,0px)+20px)] pb-[calc(env(safe-area-inset-bottom,0px)+28px)] overflow-y-auto select-none">
      {!isNativeAndroid() && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg"
          onChange={handleWebFileChange}
          className="hidden"
        />
      )}

      {/* ==================== STEP 1: WELCOME ==================== */}
      {step === 1 && (
        <div className="flex-1 flex flex-col justify-between max-w-sm w-full mx-auto animate-in fade-in duration-300">
          <div className="h-4 shrink-0" />

          <div className="flex flex-col items-center text-center my-auto py-4">
            <div
              className="w-56 h-56 sm:w-64 sm:h-64 rounded-full flex items-center justify-center mb-6"
              style={{
                background:
                  'radial-gradient(circle, rgba(221,214,254,0.68) 0%, rgba(237,233,254,0.32) 52%, transparent 74%)',
              }}
            >
              <div
                style={{
                  filter: 'drop-shadow(0 14px 28px rgba(109, 40, 217, 0.22))',
                }}
              >
                <RaagLogo size={160} contained={false} animated />
              </div>
            </div>

            <h1 className="text-[28px] sm:text-[30px] font-extrabold tracking-tight text-[#1E103C] leading-tight">
              Welcome to Raag
            </h1>
            <p className="mt-2.5 text-[15px] text-[#5B4E75] max-w-[270px] leading-relaxed font-medium">
              Experience pure, uninterrupted music tailored for you
            </p>
          </div>

          <div className="space-y-5 pt-4 shrink-0">
            <StepDots activeStep={1} />
            <button
              onClick={() => setStep(2)}
              className="w-full min-h-[54px] rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-white font-bold text-[16px] shadow-[0_10px_24px_rgba(109,40,217,0.28)] transition-all"
            >
              Get Started
            </button>
          </div>
        </div>
      )}

      {/* ==================== STEP 2: LANGUAGE SELECTION ==================== */}
      {step === 2 && (
        <div className="flex-1 flex flex-col justify-between max-w-sm w-full mx-auto animate-in fade-in slide-in-from-right-4 duration-300">
          <div className="flex flex-col items-center text-center pt-4">
            <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#EFEAFC] ring-[10px] ring-[#F3EFFD] flex items-center justify-center mb-6">
              <RaagLogo size={76} contained={false} animated />
            </div>

            <h1 className="text-[26px] font-extrabold tracking-tight text-[#1E103C] leading-tight">
              Choose Your Language
            </h1>
            <p className="mt-2 text-sm text-[#6B5E80] max-w-[250px] leading-relaxed font-medium">
              Select your preferred language to continue
            </p>
          </div>

          {/* 2x3 Interactive Language Card Grid */}
          <div className="grid grid-cols-2 gap-3 my-auto py-5">
            {LANGUAGE_CARDS.map((lang) => {
              const selected = currentLanguage === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleLanguagePick(lang.code)}
                  className={`relative min-h-[64px] px-4 py-3.5 rounded-2xl bg-white flex items-center justify-center text-center transition-all active:scale-[0.97] ${
                    selected
                      ? 'border-2 border-[#6D28D9] shadow-[0_8px_20px_rgba(109,40,217,0.14)]'
                      : 'border border-[#E6E2F3] hover:border-[#C4B5FD] shadow-sm'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-[#6D28D9] text-white flex items-center justify-center shadow-sm">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}
                  <span
                    className={`text-[17px] tracking-tight ${
                      selected ? 'font-bold text-[#1E103C]' : 'font-medium text-[#342654]'
                    }`}
                  >
                    {lang.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-5 pt-2 shrink-0">
            <StepDots activeStep={2} />
            <button
              onClick={() => setStep(3)}
              className="w-full min-h-[54px] rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-white font-bold text-[16px] shadow-[0_10px_24px_rgba(109,40,217,0.28)] transition-all"
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {/* ==================== STEP 3: ACCESS YOUR MUSIC (AUDIO ONLY) ==================== */}
      {step === 3 && (
        <div className="flex-1 flex flex-col justify-between max-w-sm w-full mx-auto animate-in fade-in slide-in-from-right-4 duration-300">
          <div className="h-4 shrink-0" />

          <div className="flex flex-col items-center text-center my-auto py-4">
            <div className="mb-6">
              <MusicFolderIllustration />
            </div>

            <h1 className="text-[28px] font-extrabold tracking-tight text-[#1E103C] leading-tight">
              Access Your Music
            </h1>
            <p className="mt-2.5 text-[15px] text-[#5B4E75] max-w-[270px] leading-relaxed font-medium">
              Required permission to scan and play your offline songs
            </p>

            {permissionDenied && (
              <p className="mt-4 text-xs font-medium text-[#6D28D9] bg-[#EFEAFC] border border-[#DDD6FE] px-3.5 py-2 rounded-xl max-w-[280px]">
                {isPermanentlyDenied
                  ? 'Storage access was denied. Open Android Settings to allow Audio permission, or explore demo music below.'
                  : 'Permission is needed to read offline audio files. Tap Allow Music Access to try again.'}
              </p>
            )}
          </div>

          <div className="space-y-4 pt-3 shrink-0">
            <StepDots activeStep={3} />

            <button
              onClick={() => triggerAudioAccessOnly(false)}
              disabled={isRequesting}
              className="w-full min-h-[54px] rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-white font-bold text-[16px] shadow-[0_10px_24px_rgba(109,40,217,0.28)] flex items-center justify-center gap-2 transition-all disabled:opacity-65"
            >
              {isRequesting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Scanning Music...</span>
                </>
              ) : isPermanentlyDenied && isNativeAndroid() ? (
                <>
                  <SettingsIcon className="w-4 h-4" />
                  <span>Open App Settings</span>
                </>
              ) : (
                <>
                  {!isNativeAndroid() && <FolderOpen className="w-4 h-4" />}
                  <span>Allow Music Access</span>
                </>
              )}
            </button>

            {permissionDenied && (
              <button
                onClick={handleSkipWithDemo}
                className="w-full min-h-[40px] rounded-full text-xs font-semibold text-[#6D28D9] hover:bg-[#EFEAFC] flex items-center justify-center gap-1.5 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Or continue with demo music</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
