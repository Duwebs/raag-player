import React, { useEffect, useState } from 'react';
import { RaagLogo } from './RaagLogo';

interface SplashScreenProps {
  isAppReady: boolean;
  onExited?: () => void;
}

const MIN_DISPLAY_MS = 1250;
const EXIT_CURTAIN_MS = 420;

export const SplashScreen: React.FC<SplashScreenProps> = ({ isAppReady, onExited }) => {
  const [minElapsed, setMinElapsed] = useState(false);
  const [progress, setProgress] = useState(14);
  const [isExiting, setIsExiting] = useState(false);
  const [isUnmounted, setIsUnmounted] = useState(false);

  useEffect(() => {
    const t1 = window.setTimeout(() => setProgress(54), 120);
    const t2 = window.setTimeout(() => setProgress(84), 680);
    const minTimer = window.setTimeout(() => {
      setMinElapsed(true);
    }, MIN_DISPLAY_MS);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(minTimer);
    };
  }, []);

  useEffect(() => {
    if (!isAppReady || !minElapsed || isExiting) return;
    setProgress(100);
    const finishWait = window.setTimeout(() => {
      setIsExiting(true);
    }, 180);
    const exitTimer = window.setTimeout(() => {
      setIsUnmounted(true);
      onExited?.();
    }, 180 + EXIT_CURTAIN_MS);
    return () => {
      window.clearTimeout(finishWait);
      window.clearTimeout(exitTimer);
    };
  }, [isAppReady, minElapsed, isExiting, onExited]);

  if (isUnmounted) return null;

  return (
    <div
      aria-hidden={isExiting}
      className={`fixed inset-0 z-[9999] bg-[#F8F7FC] flex flex-col items-center justify-between px-6 pt-[calc(env(safe-area-inset-top,0px)+24px)] pb-[calc(env(safe-area-inset-bottom,0px)+32px)] select-none overflow-hidden ${
        isExiting ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        transform: isExiting ? 'scale(1.05)' : 'scale(1)',
        opacity: isExiting ? 0 : 1,
        transition: `transform ${EXIT_CURTAIN_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${EXIT_CURTAIN_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        willChange: 'transform, opacity',
      }}
    >
      {/* Top spacer for balanced vertical optical center */}
      <div className="h-4 shrink-0" />

      {/* Center Stage: Concentric Lavender Ripple Rings + Stag Play Logo + Typography */}
      <div className="relative flex flex-col items-center justify-center my-auto">
        <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72">
          {/* Concentric Subtle Lavender Ripple Rings */}
          <span className="absolute w-36 h-36 rounded-full border-[1.5px] border-[#DDD6FE]/70 animate-pulse" />
          <span className="absolute w-48 h-48 rounded-full border-[1.5px] border-[#DDD6FE]/50" />
          <span className="absolute w-60 h-60 rounded-full border-[1.5px] border-[#DDD6FE]/35" />
          <span className="hidden sm:block absolute w-72 h-72 rounded-full border border-[#DDD6FE]/20" />

          <div
            className="relative z-10 flex items-center justify-center rounded-full"
            style={{
              filter: 'drop-shadow(0 14px 28px rgba(109, 40, 217, 0.22))',
            }}
          >
            <RaagLogo size={136} contained={false} animated drawOnMount />
          </div>
        </div>

        <h1 className="mt-2 text-[32px] sm:text-4xl font-extrabold tracking-tight text-[#2E1065] leading-tight">
          Raag Player
        </h1>
        <p className="mt-1.5 text-[15px] font-medium text-[#6B5E80] tracking-wide">
          Pure Sound, Every Note
        </p>
      </div>

      {/* Bottom Smooth Violet Progress Indicator */}
      <div className="w-full max-w-[230px] shrink-0 pb-4">
        <div className="w-full h-1.5 rounded-full bg-[#DDD6FE] overflow-hidden shadow-inner">
          <div
            className="h-full rounded-full transition-all duration-500 ease-out"
            style={{
              width: `${progress}%`,
              background: 'linear-gradient(90deg, #6D28D9 0%, #8B5CF6 100%)',
            }}
          />
        </div>
      </div>
    </div>
  );
};
