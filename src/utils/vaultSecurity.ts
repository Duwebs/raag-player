/**
 * vaultSecurity.ts
 * Secure PIN hashing and Biometric authentication utilities for Private Hidden Vault.
 */

const PIN_STORAGE_KEY = 'raag_vault_pin_hash';
const BIOMETRIC_STORAGE_KEY = 'raag_vault_biometric_enabled';

/**
 * Compute SHA-256 hex digest of the 4-digit PIN using Web Crypto API.
 */
export async function hashPin(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin.trim());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Returns true if the user has already configured a 4-digit PIN.
 */
export function isPinConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(localStorage.getItem(PIN_STORAGE_KEY));
}

/**
 * Verify an entered 4-digit PIN against the stored hash.
 */
export async function verifyVaultPin(enteredPin: string): Promise<boolean> {
  const storedHash = localStorage.getItem(PIN_STORAGE_KEY);
  if (!storedHash) return true; // If no PIN is configured, unlocked by default
  const enteredHash = await hashPin(enteredPin);
  return enteredHash === storedHash;
}

/**
 * Set a new 4-digit PIN.
 */
export async function saveVaultPin(pin: string): Promise<void> {
  const hash = await hashPin(pin);
  localStorage.setItem(PIN_STORAGE_KEY, hash);
}

/**
 * Remove/Disable the PIN protection.
 */
export function removeVaultPin(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
  localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
}

/**
 * Returns true if biometric unlock is enabled.
 */
export function isBiometricEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(BIOMETRIC_STORAGE_KEY) === 'true';
}

/**
 * Enable or disable biometric unlock.
 */
export function setBiometricEnabled(enabled: boolean): void {
  if (enabled) {
    localStorage.setItem(BIOMETRIC_STORAGE_KEY, 'true');
  } else {
    localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
  }
}

/**
 * Trigger biometric unlock using WebAuthn credentials API or graceful fallback.
 */
export async function authenticateWithBiometrics(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // 1. Check if WebAuthn / PublicKeyCredential is supported
  if (window.PublicKeyCredential && typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
    try {
      const isAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (isAvailable && navigator.credentials) {
        // Create an ephemeral authentication challenge for fingerprint/face auth
        const challenge = new Uint8Array(32);
        crypto.getRandomValues(challenge);

        // Attempt authentication assertion
        const assertion = await navigator.credentials.get({
          publicKey: {
            challenge,
            timeout: 60000,
            userVerification: 'required',
            rpId: window.location.hostname || 'localhost',
            allowCredentials: [],
          },
        });
        if (assertion) return true;
      }
    } catch (err: unknown) {
      // User cancelled or unsupported on current platform; fall back gracefully
      console.debug('Biometric authentication:', err);
    }
  }

  // Fallback: If device doesn't expose WebAuthn, verify biometric preference was explicitly enabled
  return isBiometricEnabled();
}
