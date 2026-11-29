import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, RotateCcw, Sparkles, Tag, X } from 'lucide-react';
import { Track } from '../types';
import {
  OnlineCoverSuggestion,
  compressImageToCoverArt,
  downloadCoverAsDataUrl,
  fetchOnlineCoverMatches,
} from '../utils/coverArtFetcher';
import { AnimatedBottomSheet } from './MotionPrimitives';
import { RaagLogo } from './RaagLogo';

interface EditTrackSheetProps {
  isOpen: boolean;
  track: Track | null;
  onClose: () => void;
  onSave: (
    trackId: string,
    updates: {
      title: string;
      artist: string;
      album: string;
      coverArt?: string;
    }
  ) => Promise<void> | void;
}

export const EditTrackSheet: React.FC<EditTrackSheetProps> = ({
  isOpen,
  track,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [coverArt, setCoverArt] = useState<string | undefined>(undefined);
  const [isFetchingOnline, setIsFetchingOnline] = useState(false);
  const [applyingMatchId, setApplyingMatchId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<OnlineCoverSuggestion[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgErr, setImgErr] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && track) {
      setTitle(track.title || '');
      setArtist(track.artist || '');
      setAlbum(track.album || '');
      setCoverArt(track.coverArt);
      setSuggestions([]);
      setNotice(null);
      setErrorMsg(null);
      setImgErr(false);
      setIsFetchingOnline(false);
      setApplyingMatchId(null);
    }
  }, [isOpen, track?.id]);

  if (!track) return null;

  const handleGalleryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    try {
      const dataUrl = await compressImageToCoverArt(file, 512);
      setCoverArt(dataUrl);
      setImgErr(false);
      setNotice('Gallery cover applied (512×512)');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process selected photo');
    }
  };

  const handleAutoMatch = async () => {
    const qTitle = title.trim() || track.title;
    const qArtist = artist.trim();
    if (!qTitle) {
      setErrorMsg('Enter a song title first to search artwork');
      return;
    }

    setErrorMsg(null);
    setNotice(null);
    setIsFetchingOnline(true);
    try {
      const results = await fetchOnlineCoverMatches(qTitle, qArtist);
      setSuggestions(results);
      if (results.length === 0) {
        setErrorMsg('No matching album covers found. Try simplifying the title.');
      } else {
        setNotice(`Found ${results.length} cover & metadata matches`);
      }
    } catch {
      setErrorMsg('Online lookup failed. Check your internet connection.');
    } finally {
      setIsFetchingOnline(false);
    }
  };

  const handleApplySuggestion = async (item: OnlineCoverSuggestion) => {
    setErrorMsg(null);
    setApplyingMatchId(item.id);
    try {
      const dataUrl = await downloadCoverAsDataUrl(item.artworkUrl, 512);
      setTitle(item.title);
      setArtist(item.artist);
      setAlbum(item.album);
      setCoverArt(dataUrl);
      setImgErr(false);
      setNotice(`Applied "${item.album}" from ${item.source}`);
    } catch {
      setErrorMsg('Could not download artwork from remote server');
    } finally {
      setApplyingMatchId(null);
    }
  };

  const handleResetDefaultArt = () => {
    setErrorMsg(null);
    // Restore original embedded art if one was preserved before custom edit; otherwise reset to Raag Stag emblem
    const restored =
      track.originalCoverArt && track.originalCoverArt !== coverArt
        ? track.originalCoverArt
        : undefined;
    setCoverArt(restored);
    setImgErr(false);
    setNotice(
      restored ? 'Restored original embedded cover art' : 'Reset artwork to Raag Stag emblem'
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim() || track.title;
    const cleanArtist = artist.trim() || 'Unknown Artist';
    const cleanAlbum = album.trim() || 'Unknown Album';

    await onSave(track.id, {
      title: cleanTitle,
      artist: cleanArtist,
      album: cleanAlbum,
      coverArt,
    });
    onClose();
  };

  return (
    <AnimatedBottomSheet
      isOpen={isOpen}
      onClose={onClose}
      zIndexClass="z-[75]"
      backgroundColor="#0C0B10"
      borderColor="#262038"
      maxHeightClass="max-h-[90dvh]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleGalleryFile}
        className="hidden"
      />

      <form onSubmit={handleSubmit} className="px-5 pb-7 pt-1 space-y-4 text-white select-none">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[#6D28D9]/20 border border-[#8B5CF6]/40 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5 text-[#A78BFA]" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold tracking-tight leading-none">
                Edit Song Info &amp; Cover Art
              </h3>
              <p className="text-[11px] text-zinc-400 mt-1">
                Updates library, lockscreen &amp; home widget
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-400"
            aria-label="Close editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cover Preview + 3 Ways to Set Cover Art */}
        <div className="rounded-[22px] bg-[#14121D] border border-white/10 p-3.5 flex items-center gap-3.5">
          <div className="w-24 h-24 rounded-[18px] overflow-hidden shrink-0 border border-white/15 bg-[#F8F7FC] flex items-center justify-center shadow-xl">
            {coverArt && !imgErr ? (
              <img
                src={coverArt}
                alt={title || track.title}
                className="w-full h-full object-cover"
                onError={() => setImgErr(true)}
              />
            ) : (
              <RaagLogo size={68} contained={false} />
            )}
          </div>

          <div className="flex-1 min-w-0 space-y-2">
            <button
              type="button"
              onClick={handleAutoMatch}
              disabled={isFetchingOnline}
              className="w-full min-h-[38px] px-3 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-xs font-bold text-white flex items-center justify-center gap-1.5 shadow-md shadow-[#6D28D9]/30 transition-all disabled:opacity-65"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isFetchingOnline ? 'animate-spin' : ''}`} />
              <span>{isFetchingOnline ? 'Searching Online...' : 'Auto-Match Online'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[36px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-200 flex items-center justify-center gap-1.5 transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#C4B5FD]" />
                <span>Gallery</span>
              </button>

              <button
                type="button"
                onClick={handleResetDefaultArt}
                className="min-h-[36px] px-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-zinc-300 flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>

        {/* Auto-Match Online Suggestions Strip */}
        {suggestions.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#C4B5FD]">
                Tap a Match to Apply
              </span>
              <span className="text-[10px] text-zinc-400">600×600 Artwork</span>
            </div>

            <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 no-scrollbar">
              {suggestions.map((item) => {
                const isLoadingItem = applyingMatchId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleApplySuggestion(item)}
                    disabled={Boolean(applyingMatchId)}
                    className="shrink-0 w-36 rounded-2xl bg-[#181524] hover:bg-[#221D33] border border-white/10 hover:border-[#8B5CF6]/60 p-2 text-left flex flex-col gap-2 transition-all active:scale-95 disabled:opacity-60"
                  >
                    <div className="relative w-full aspect-square rounded-xl overflow-hidden bg-[#100E18]">
                      <img
                        src={item.previewThumbUrl || item.artworkUrl}
                        alt={item.album}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/75 text-[9px] font-bold text-[#DDD6FE]">
                        {item.source}
                      </span>
                      {isLoadingItem && (
                        <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                          <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{item.title}</p>
                      <p className="text-[10px] text-zinc-400 truncate">{item.artist}</p>
                      <p className="text-[10px] text-[#A78BFA] truncate">{item.album}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {notice && !errorMsg && (
          <div className="px-3 py-2 rounded-xl bg-[#6D28D9]/20 border border-[#8B5CF6]/35 text-[11px] font-medium text-[#DDD6FE] text-center">
            {notice}
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-[11px] font-medium text-rose-300 text-center">
            {errorMsg}
          </div>
        )}

        {/* Editable Metadata Inputs */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
              Song Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Song title"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#161421] border border-white/10 focus:border-[#8B5CF6] text-sm font-medium text-white focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                Artist Name
              </label>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Artist name"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#161421] border border-white/10 focus:border-[#8B5CF6] text-sm font-medium text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                Album Name
              </label>
              <input
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                placeholder="Album name"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#161421] border border-white/10 focus:border-[#8B5CF6] text-sm font-medium text-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-sm font-semibold text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-[1.5] min-h-[48px] rounded-2xl bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.98] text-sm font-bold text-white shadow-[0_10px_24px_rgba(109,40,217,0.38)] flex items-center justify-center gap-2 transition-all"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Save Changes</span>
          </button>
        </div>
      </form>
    </AnimatedBottomSheet>
  );
};
