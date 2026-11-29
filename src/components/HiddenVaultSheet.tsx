/**
 * HiddenVaultSheet.tsx
 * Private PIN-Locked Vault with 4-Digit Keypad & Biometric Authentication.
 * Features:
 * - Royal Purple & Matte Black frosted dark glass bottom sheet
 * - Purple Shield-Padlock badge
 * - 4 animated purple PIN dots with shake animation on invalid attempts
 * - 3x4 numeric keypad with Fingerprint unlock & Backspace keys
 * - In-vault playback of private tracks
 * - Auto-locking on exit and app backgrounding
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  Delete,
  Fingerprint,
  Lock,
  Pause,
  Play,
  Settings as SettingsIcon,
  ShieldAlert,
  Unlock,
  Volume2,
} from 'lucide-react';
import { Track } from '../types';
import {
  authenticateWithBiometrics,
  isBiometricEnabled,
  isPinConfigured,
  removeVaultPin,
  saveVaultPin,
  setBiometricEnabled,
  verifyVaultPin,
} from '../utils/vaultSecurity';
import { AnimatedBottomSheet } from './MotionPrimitives';

interface HiddenVaultSheetProps {
  isOpen: boolean;
  onClose: () => void;
  hiddenTracks: Track[];
  onUnhideTrack: (id: string) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayVaultTrack?: (track: Track) => void;
  onTogglePlay?: () => void;
  onShowToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

type VaultViewMode =
  | 'enter_pin'
  | 'setup_new_pin'
  | 'confirm_new_pin'
  | 'unlocked'
  | 'manage_security';

export const HiddenVaultSheet: React.FC<HiddenVaultSheetProps> = ({
  isOpen,
  onClose,
  hiddenTracks,
  onUnhideTrack,
  currentTrack,
  isPlaying,
  onPlayVaultTrack,
  onTogglePlay,
  onShowToast,
}) => {
  const [viewMode, setViewMode] = useState<VaultViewMode>('enter_pin');
  const [enteredPin, setEnteredPin] = useState<string>('');
  const [setupPinTemp, setSetupPinTemp] = useState<string>('');
  const [isShaking, setIsShaking] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [biometricsAvailable, setBiometricsAvailable] = useState(false);
  const [biometricsActive, setBiometricsActive] = useState(isBiometricEnabled);

  // Check initial security state whenever sheet opens
  const resetToLock = useCallback(() => {
    const hasPin = isPinConfigured();
    setViewMode(hasPin ? 'enter_pin' : 'setup_new_pin');
    setEnteredPin('');
    setSetupPinTemp('');
    setErrorMessage('');
    setIsShaking(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      resetToLock();
      setBiometricsActive(isBiometricEnabled());
      // Check if platform supports WebAuthn / Biometrics
      if (typeof window !== 'undefined' && window.PublicKeyCredential) {
        PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()
          .then((avail) => setBiometricsAvailable(avail))
          .catch(() => setBiometricsAvailable(false));
      }
    } else {
      // Auto-lock when sheet is closed
      resetToLock();
    }
  }, [isOpen, resetToLock]);

  // Auto-lock when app is backgrounded / screen turned off
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        resetToLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [resetToLock]);

  const triggerHaptic = (success = true) => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(success ? 25 : [50, 40, 50]);
    }
  };

  const triggerShake = (msg: string) => {
    triggerHaptic(false);
    setIsShaking(true);
    setErrorMessage(msg);
    setTimeout(() => {
      setIsShaking(false);
      setEnteredPin('');
    }, 500);
  };

  // Process completed 4-digit PIN
  const handlePinCompleted = useCallback(
    async (pin: string) => {
      if (viewMode === 'enter_pin') {
        const isValid = await verifyVaultPin(pin);
        if (isValid) {
          triggerHaptic(true);
          setViewMode('unlocked');
          setErrorMessage('');
          setEnteredPin('');
        } else {
          triggerShake('Incorrect PIN. Try again.');
        }
      } else if (viewMode === 'setup_new_pin') {
        triggerHaptic(true);
        setSetupPinTemp(pin);
        setEnteredPin('');
        setViewMode('confirm_new_pin');
        setErrorMessage('');
      } else if (viewMode === 'confirm_new_pin') {
        if (pin === setupPinTemp) {
          await saveVaultPin(pin);
          triggerHaptic(true);
          onShowToast('Vault PIN set successfully', 'success');
          setViewMode('unlocked');
          setEnteredPin('');
          setSetupPinTemp('');
        } else {
          triggerShake('PINs did not match. Start over.');
          setTimeout(() => {
            setViewMode('setup_new_pin');
            setSetupPinTemp('');
          }, 600);
        }
      }
    },
    [viewMode, setupPinTemp, onShowToast]
  );

  const handleKeyPress = (num: string) => {
    if (enteredPin.length >= 4) return;
    const next = enteredPin + num;
    setEnteredPin(next);
    triggerHaptic(true);
    if (next.length === 4) {
      handlePinCompleted(next);
    }
  };

  const handleBackspace = () => {
    if (enteredPin.length > 0) {
      setEnteredPin(enteredPin.slice(0, -1));
      triggerHaptic(true);
      setErrorMessage('');
    }
  };

  const handleBiometricAuth = async () => {
    triggerHaptic(true);
    const success = await authenticateWithBiometrics();
    if (success) {
      triggerHaptic(true);
      setViewMode('unlocked');
      onShowToast('Unlocked with Biometrics', 'success');
    } else {
      triggerShake('Biometric authentication failed');
    }
  };

  const handleToggleBiometrics = (enabled: boolean) => {
    setBiometricEnabled(enabled);
    setBiometricsActive(enabled);
    onShowToast(enabled ? 'Biometric unlock enabled' : 'Biometric unlock disabled', 'info');
  };

  const handleRemovePin = () => {
    removeVaultPin();
    onShowToast('Vault PIN removed', 'info');
    setViewMode('setup_new_pin');
    setEnteredPin('');
  };

  return (
    <AnimatedBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-50"
      backgroundColor="#0A0814"
      borderColor="rgba(109, 40, 217, 0.45)"
      maxHeightClass="max-h-[88dvh]"
    >
      <div className="px-6 pb-6 pt-1 flex flex-col items-center">
        {/* ==================== UNLOCKED PRIVATE VAULT VIEW ==================== */}
        {viewMode === 'unlocked' ? (
          <div className="w-full flex flex-col space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#241A42] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-[#6D28D9]/25 flex items-center justify-center border border-[#7C3AED]/40">
                  <Unlock className="w-4 h-4 text-[#A855F7]" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white leading-tight">Hidden Vault</h3>
                  <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Unlocked Session
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setViewMode('manage_security')}
                  className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                  title="Vault Settings"
                  aria-label="Vault Settings"
                >
                  <SettingsIcon className="w-4 h-4" />
                </button>
                <button
                  onClick={resetToLock}
                  className="px-3 py-1.5 rounded-full bg-[#241944] text-[#C084FC] hover:bg-[#342461] text-xs font-semibold flex items-center gap-1 border border-[#6D28D9]/40 active:scale-95 transition-all"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock</span>
                </button>
              </div>
            </div>

            {/* Private Tracks List */}
            <div className="space-y-2 max-h-[55dvh] overflow-y-auto pr-1">
              {hiddenTracks.length > 0 ? (
                hiddenTracks.map((trk) => {
                  const isCurrent = currentTrack?.id === trk.id;
                  return (
                    <div
                      key={trk.id}
                      className={`p-3 rounded-2xl flex items-center justify-between gap-3 border transition-all ${
                        isCurrent
                          ? 'bg-[#1E1338] border-[#7C3AED]/60 shadow-[0_4px_16px_rgba(109,40,217,0.25)]'
                          : 'bg-[#120E22] border-[#251A44] hover:border-[#6D28D9]/40'
                      }`}
                    >
                      {/* Play Vault Track Button */}
                      <button
                        onClick={() => {
                          if (isCurrent && onTogglePlay) {
                            onTogglePlay();
                          } else if (onPlayVaultTrack) {
                            onPlayVaultTrack(trk);
                          }
                        }}
                        className="w-9 h-9 rounded-full bg-[#6D28D9] text-white flex items-center justify-center shrink-0 active:scale-90 transition-transform shadow-md"
                        aria-label={isCurrent && isPlaying ? 'Pause' : 'Play'}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>

                      {/* Title & Artist */}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                          {isCurrent && (
                            <Volume2 className="w-3.5 h-3.5 text-[#A855F7] shrink-0 animate-pulse" />
                          )}
                          <span className="truncate">{trk.title}</span>
                        </div>
                        <div className="text-xs text-zinc-400 truncate">{trk.artist}</div>
                      </div>

                      {/* Restore / Unhide Button */}
                      <button
                        onClick={() => {
                          onUnhideTrack(trk.id);
                          onShowToast(`Restored "${trk.title}" to library`, 'success');
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl bg-purple-950/60 hover:bg-purple-900/80 text-[#D8B4FE] text-xs font-semibold border border-purple-500/30 active:scale-95 transition-all"
                      >
                        Restore
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-12 flex flex-col items-center justify-center text-zinc-500 space-y-2">
                  <div className="w-12 h-12 rounded-full bg-[#18112C] border border-[#2D1F52] flex items-center justify-center">
                    <Lock className="w-5 h-5 text-[#8B5CF6]/50" />
                  </div>
                  <span className="text-sm font-medium text-zinc-300">No Private Tracks in Vault</span>
                  <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
                    Tap the options icon (<span className="text-zinc-300 font-bold">⋮</span>) on any song in your library and select <span className="text-zinc-300">&quot;Hide track&quot;</span> to isolate it in this private vault.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : viewMode === 'manage_security' ? (
          /* ==================== VAULT SECURITY SETTINGS ==================== */
          <div className="w-full flex flex-col space-y-4">
            <div className="flex items-center gap-2 border-b border-[#241A42] pb-3">
              <button
                onClick={() => setViewMode('unlocked')}
                className="p-1 rounded-full text-zinc-400 hover:text-white"
                aria-label="Back to vault"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h3 className="text-lg font-bold text-white">Vault Security</h3>
            </div>

            <div className="space-y-3 pt-1">
              {/* Change PIN */}
              <button
                onClick={() => {
                  setViewMode('setup_new_pin');
                  setEnteredPin('');
                  setSetupPinTemp('');
                }}
                className="w-full flex items-center justify-between p-3.5 bg-[#140F27] border border-[#261B4A] rounded-2xl hover:bg-[#1D143B] transition-colors"
              >
                <div>
                  <span className="text-sm font-semibold text-white block">Change 4-Digit PIN</span>
                  <span className="text-xs text-zinc-500">Update your vault passkey</span>
                </div>
                <span className="text-xs text-[#A855F7] font-semibold">Change</span>
              </button>

              {/* Biometrics Toggle */}
              <div className="flex items-center justify-between p-3.5 bg-[#140F27] border border-[#261B4A] rounded-2xl">
                <div className="flex items-center gap-3">
                  <Fingerprint className="w-5 h-5 text-[#A855F7]" />
                  <div>
                    <span className="text-sm font-semibold text-white block">Biometric / Fingerprint</span>
                    <span className="text-xs text-zinc-500">
                      {biometricsAvailable ? 'Quick unlock with fingerprint' : 'Requires device hardware support'}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={biometricsActive}
                  onChange={(e) => handleToggleBiometrics(e.target.checked)}
                  className="w-5 h-5 cursor-pointer shrink-0 accent-[#7C3AED]"
                />
              </div>

              {/* Remove PIN */}
              <button
                onClick={handleRemovePin}
                className="w-full p-3.5 bg-rose-950/20 border border-rose-900/40 rounded-2xl text-left hover:bg-rose-950/30 transition-colors"
              >
                <span className="text-sm font-semibold text-rose-400 block">Remove Vault PIN</span>
                <span className="text-xs text-zinc-500">Anyone will be able to open Hidden files</span>
              </button>
            </div>
          </div>
        ) : (
          /* ==================== 4-DIGIT PIN KEYPAD LOCK SCREEN ==================== */
          <div className="w-full flex flex-col items-center">
            {/* Purple Shield-Padlock Icon Badge */}
            <div className="relative mt-1 mb-2">
              <div className="w-18 h-18 rounded-2xl flex items-center justify-center p-3">
                <svg
                  viewBox="0 0 24 24"
                  className="w-14 h-14 text-[#8B5CF6] filter drop-shadow-[0_0_18px_rgba(139,92,246,0.65)]"
                  fill="currentColor"
                >
                  {/* Shield with embedded lock shackle and keyhole */}
                  <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 6c1.66 0 3 1.34 3 3v2h-6v-2c0-1.66 1.34-3 3-3zm3 9h-6v-4h6v4z" />
                  <circle cx="12" cy="14" r="1.2" fill="#0A0814" />
                </svg>
              </div>
            </div>

            {/* Header Titles */}
            <h2 className="text-2xl font-bold text-white tracking-tight mt-1">
              {viewMode === 'setup_new_pin'
                ? 'Set Vault PIN'
                : viewMode === 'confirm_new_pin'
                ? 'Confirm Vault PIN'
                : 'Hidden Vault'}
            </h2>
            <p className="text-xs text-zinc-400 mt-1 mb-4 text-center">
              {viewMode === 'setup_new_pin'
                ? 'Enter a new 4-digit PIN to protect private tracks'
                : viewMode === 'confirm_new_pin'
                ? 'Re-enter your 4-digit PIN to confirm'
                : 'Enter 4-digit PIN to unlock private tracks'}
            </p>

            {/* Error Message */}
            {errorMessage && (
              <div className="text-xs text-rose-400 font-medium mb-3 animate-in fade-in flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* 4 Animated Purple PIN Indicator Dots */}
            <div
              className={`flex items-center justify-center gap-4 my-2 ${
                isShaking ? 'animate-[shake_0.4s_ease-in-out]' : ''
              }`}
            >
              {[0, 1, 2, 3].map((idx) => {
                const isFilled = enteredPin.length > idx;
                return (
                  <div
                    key={idx}
                    className={`w-4 h-4 rounded-full transition-all duration-200 ${
                      isFilled
                        ? 'bg-[#8B5CF6] scale-110 shadow-[0_0_12px_rgba(139,92,246,0.85)]'
                        : 'bg-[#181329] border border-[#6D28D9]/40'
                    }`}
                  />
                );
              })}
            </div>

            {/* 3x4 Numeric Keypad */}
            <div className="grid grid-cols-3 gap-y-3 gap-x-8 max-w-[280px] w-full mx-auto mt-6 pb-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  onClick={() => handleKeyPress(digit)}
                  className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-normal text-white hover:bg-white/5 active:bg-white/10 active:scale-95 transition-all select-none mx-auto"
                >
                  {digit}
                </button>
              ))}

              {/* Bottom Row: Fingerprint Button */}
              <button
                onClick={handleBiometricAuth}
                className="w-14 h-14 rounded-full bg-[#261845] hover:bg-[#34225C] active:scale-90 border border-[#7C3AED]/40 flex items-center justify-center text-[#A855F7] transition-all mx-auto shadow-sm"
                aria-label="Fingerprint unlock"
                title="Fingerprint unlock"
              >
                <Fingerprint className="w-7 h-7 text-[#A855F7]" />
              </button>

              {/* Bottom Row: Digit 0 */}
              <button
                onClick={() => handleKeyPress('0')}
                className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-normal text-white hover:bg-white/5 active:bg-white/10 active:scale-95 transition-all select-none mx-auto"
              >
                0
              </button>

              {/* Bottom Row: Backspace Button */}
              <button
                onClick={handleBackspace}
                className="w-14 h-14 rounded-full flex items-center justify-center text-zinc-300 hover:text-white active:scale-90 transition-all mx-auto"
                aria-label="Backspace"
                title="Backspace"
              >
                <Delete className="w-6 h-6" />
              </button>
            </div>
          </div>
        )}
      </div>
    </AnimatedBottomSheet>
  );
};
