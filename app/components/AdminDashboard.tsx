'use client';

import { useCallback, useEffect, useState } from 'react';

interface JobSummary {
  id: number;
  transit_id: number | null;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  target_rasi?: string | null;
  title: string | null;
  status: string;
  output_path: string | null;
  script_approved?: number | boolean;
  approved_at?: string | null;
  youtube_description?: string | null;
  youtube_tags?: string | null;
  youtube_privacy?: 'private' | 'unlisted' | 'public';
  youtube_publish_at?: string | null;
  youtube_video_id?: string | null;
  youtube_url?: string | null;
  published_at?: string | null;
  created_at: string;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  transit_date: string | null;
  change_type: string | null;
  scenes_count: number;
  audio_ready_count: number;
  total_duration_seconds: number | string | null;
}

interface YouTubeStatus {
  configured: boolean;
  connected: boolean;
  channelTitle: string | null;
}

interface VideoScene {
  id: number;
  job_id: number;
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
  audio_path: string | null;
  duration_seconds: number | string | null;
}

interface TransitCheckResult {
  success: boolean;
  dateChecked?: string;
  detectedChanges?: Array<{
    planet: string;
    from: string;
    to: string;
    type: string;
    videoFormat: string;
  }>;
  allPlanetsToday?: Array<{
    planet: string;
    rasi: string;
    nakshatra: string;
  }>;
  error?: string;
}

function getDateInputDefault(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().split('T')[0];
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Server returned non-JSON response (HTTP ${res.status}). Check server logs or refresh the page.`);
  }
}

function formatDuration(seconds: number | string | null | undefined): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return '—';
  const mins = Math.floor(num / 60);
  const secs = Math.round(num % 60);
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'AUDIO_DONE':
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25';
    case 'SCRIPT_DONE':
      return 'bg-sky-500/10 text-sky-400 border-sky-500/25';
    case 'COMPLETED':
    case 'PUBLISHED':
      return 'bg-violet-500/10 text-violet-400 border-violet-500/25';
    case 'RENDERING':
      return 'bg-indigo-500/10 text-indigo-400 border-indigo-500/25';
    case 'FAILED':
      return 'bg-rose-500/10 text-rose-400 border-rose-500/25';
    default:
      return 'bg-amber-500/10 text-amber-400 border-amber-500/25';
  }
}

export default function AdminDashboard() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [selectedJob, setSelectedJob] = useState<JobSummary | null>(null);
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [loadingScenes, setLoadingScenes] = useState(false);

  const [targetDate, setTargetDate] = useState(() => getDateInputDefault(0));
  const [compareDate, setCompareDate] = useState(() => getDateInputDefault(-1));
  const [checkingTransits, setCheckingTransits] = useState(false);
  const [checkResult, setCheckResult] = useState<TransitCheckResult | null>(null);

  const [preparingJobIds, setPreparingJobIds] = useState<number[]>([]);
  const [creatingJob, setCreatingJob] = useState(false);
  const [newJobFormat, setNewJobFormat] = useState<
    'SHORTS_1M' | 'LONG_15M' | 'INDIVIDUAL_12_SHORTS' | 'INDIVIDUAL_12_LONG'
  >('SHORTS_1M');
  const [renderingJobId, setRenderingJobId] = useState<number | null>(null);
  const [approvingJobId, setApprovingJobId] = useState<number | null>(null);
  const [publishingJobId, setPublishingJobId] = useState<number | null>(null);
  const [savingSceneId, setSavingSceneId] = useState<number | null>(null);
  const [draftScripts, setDraftScripts] = useState<Record<number, string>>({});
  const [ytStatus, setYtStatus] = useState<YouTubeStatus | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftPrivacy, setDraftPrivacy] = useState<'private' | 'unlisted' | 'public'>('private');
  const [draftPublishAt, setDraftPublishAt] = useState('');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const syncDraftJobMeta = useCallback((job: JobSummary | null) => {
    if (!job) return;
    setDraftTitle(job.title ?? '');
    setDraftDescription(job.youtube_description ?? '');
    setDraftTags(job.youtube_tags ?? '');
    setDraftPrivacy(job.youtube_privacy ?? 'private');
    setDraftPublishAt(
      job.youtube_publish_at
        ? String(job.youtube_publish_at).replace(' ', 'T').slice(0, 16)
        : ''
    );
  }, []);

  const loadJobs = useCallback(async (keepSelection = true) => {
    setLoadingJobs(true);
    setBannerError(null);
    try {
      const res = await fetch('/api/astro/jobs', { cache: 'no-store' });
      const data = await parseJsonResponse<{ success: boolean; jobs?: JobSummary[]; error?: string }>(res);
      if (!data.success) {
        throw new Error(data.error || 'Failed to load jobs');
      }
      const list = data.jobs ?? [];
      setJobs(list);
      if (!keepSelection || selectedJobId === null) {
        setSelectedJobId(list[0]?.id ?? null);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load jobs');
    } finally {
      setLoadingJobs(false);
    }
  }, [selectedJobId]);

  const loadJobDetail = useCallback(async (jobId: number) => {
    setLoadingScenes(true);
    try {
      const res = await fetch(`/api/astro/jobs/${jobId}`, { cache: 'no-store' });
      const data = await parseJsonResponse<{
        success: boolean;
        job?: JobSummary;
        scenes?: VideoScene[];
        error?: string;
      }>(res);
      if (!data.success) {
        throw new Error(data.error || 'Failed to load job details');
      }
      setSelectedJob(data.job ?? null);
      syncDraftJobMeta(data.job ?? null);
      const loadedScenes = data.scenes ?? [];
      setScenes(loadedScenes);
      const drafts: Record<number, string> = {};
      for (const s of loadedScenes) {
        drafts[s.id] = s.tamil_script;
      }
      setDraftScripts(drafts);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load scenes');
    } finally {
      setLoadingScenes(false);
    }
  }, []);

  const loadYouTubeStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/youtube/status', { cache: 'no-store' });
      const data = (await res.json()) as YouTubeStatus & { success?: boolean };
      if (data.success) {
        setYtStatus({
          configured: Boolean(data.configured),
          connected: Boolean(data.connected),
          channelTitle: data.channelTitle ?? null,
        });
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadYouTubeStatus();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const yt = params.get('youtube');
      if (yt === 'connected') {
        setBannerSuccess('YouTube channel connected successfully.');
        window.history.replaceState({}, '', window.location.pathname);
      } else if (yt === 'error') {
        setBannerError(`YouTube connection failed: ${params.get('message') || 'Unknown error'}`);
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  }, [loadYouTubeStatus]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/astro/jobs', { cache: 'no-store' })
      .then((res) => parseJsonResponse<{ success: boolean; jobs?: JobSummary[]; error?: string }>(res))
      .then((data) => {
        if (cancelled) return;
        if (!data.success) {
          throw new Error(data.error || 'Failed to load jobs');
        }
        const list = data.jobs ?? [];
        setJobs(list);
        setSelectedJobId((prev) => prev ?? list[0]?.id ?? null);
      })
      .catch((err) => {
        if (!cancelled) {
          setBannerError(err instanceof Error ? err.message : 'Failed to load jobs');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingJobs(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedJobId === null) return;
    let cancelled = false;
    fetch(`/api/astro/jobs/${selectedJobId}`, { cache: 'no-store' })
      .then((res) =>
        parseJsonResponse<{
          success: boolean;
          job?: JobSummary;
          scenes?: VideoScene[];
          error?: string;
        }>(res)
      )
      .then((data) => {
        if (cancelled) return;
        if (!data.success) {
          throw new Error(data.error || 'Failed to load job details');
        }
        setSelectedJob(data.job ?? null);
        syncDraftJobMeta(data.job ?? null);
        const loadedScenes = data.scenes ?? [];
        setScenes(loadedScenes);
        const drafts: Record<number, string> = {};
        for (const s of loadedScenes) {
          drafts[s.id] = s.tamil_script;
        }
        setDraftScripts(drafts);
      })
      .catch((err) => {
        if (!cancelled) {
          setBannerError(err instanceof Error ? err.message : 'Failed to load scenes');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingScenes(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedJobId, syncDraftJobMeta]);

  async function handleCheckTransits() {
    setCheckingTransits(true);
    setBannerError(null);
    setBannerSuccess(null);
    setCheckResult(null);
    try {
      const params = new URLSearchParams({ date: targetDate, compare: compareDate });
      const res = await fetch(`/api/astro/check?${params.toString()}`, { cache: 'no-store' });
      const data = await parseJsonResponse<TransitCheckResult>(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Transit check failed');
      }
      setCheckResult(data);
      const count = data.detectedChanges?.length ?? 0;
      setBannerSuccess(
        count > 0
          ? `Detected ${count} planetary transit(s) for ${data.dateChecked} and auto-generated transcript(s). Review & approve below to generate audio and video.`
          : `Checked ${data.dateChecked}: no sign changes detected compared to ${compareDate}.`
      );
      await loadJobs(true);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Transit check failed');
    } finally {
      setCheckingTransits(false);
    }
  }

  async function handleCreateManualJob() {
    setCreatingJob(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const isIndividual12 =
        newJobFormat === 'INDIVIDUAL_12_SHORTS' || newJobFormat === 'INDIVIDUAL_12_LONG';
      const videoFormat =
        newJobFormat === 'LONG_15M' || newJobFormat === 'INDIVIDUAL_12_LONG'
          ? 'LONG_15M'
          : 'SHORTS_1M';

      const res = await fetch('/api/astro/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoFormat,
          mode: isIndividual12 ? 'INDIVIDUAL_12' : 'SINGLE',
        }),
      });
      const data = await parseJsonResponse<{
        success: boolean;
        jobId?: number;
        count?: number;
        error?: string;
      }>(res);
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create job');
      }
      setBannerSuccess(
        isIndividual12
          ? `Created ${data.count ?? 12} individual Rasi jobs (${videoFormat}) with Tamil transcripts ready for astrologer review.`
          : `Created Job #${data.jobId} (${videoFormat}) with Tamil transcript ready for astrologer review.`
      );
      await loadJobs(true);
      if (data.jobId) {
        setSelectedJobId(data.jobId);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to create job');
    } finally {
      setCreatingJob(false);
    }
  }

  async function handlePrepareVideo(jobId: number, mode: 'script' | 'audio' | 'both' = 'script') {
    setPreparingJobIds((prev) => (prev.includes(jobId) ? prev : [...prev, jobId]));
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const modeParam = mode === 'both' ? '' : `&mode=${mode}`;
      const res = await fetch(`/api/astro/prepare-video?jobId=${jobId}${modeParam}`, { cache: 'no-store' });
      const data = (await res.json()) as {
        success: boolean;
        totalScenes?: number;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || data.message || 'Failed to prepare transcript');
      }
      setBannerSuccess(
        mode === 'script'
          ? `Job #${jobId} transcript ready (${data.totalScenes ?? 0} scene(s)). Please verify before generating audio & video.`
          : `Job #${jobId} ready: generated ${data.totalScenes ?? 0} scene(s) + Tamil audio.`
      );
      await loadJobs(true);
      if (selectedJobId === jobId) {
        await loadJobDetail(jobId);
      } else {
        setSelectedJobId(jobId);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to prepare transcript');
    } finally {
      setPreparingJobIds((prev) => prev.filter((id) => id !== jobId));
    }
  }

  async function handleApproveAndGenerate(jobId: number, autoPublish: boolean) {
    setApprovingJobId(jobId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch('/api/astro/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId,
          scenes: scenes.map((s) => ({
            id: s.id,
            tamil_script: draftScripts[s.id] ?? s.tamil_script,
          })),
          title: draftTitle,
          youtube_description: draftDescription,
          youtube_tags: draftTags,
          youtube_privacy: draftPrivacy,
          youtube_publish_at: draftPublishAt || null,
          autoRender: true,
          autoPublish,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        youtubeUrl?: string | null;
        privacyStatus?: string | null;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to approve and generate media');
      }
      setBannerSuccess(
        data.youtubeUrl
          ? `Job #${jobId} approved, rendered, and uploaded to YouTube (${data.privacyStatus}): ${data.youtubeUrl}`
          : `Job #${jobId} approved: generated Tamil audio & rendered MP4.`
      );
      await loadJobs(true);
      await loadJobDetail(jobId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Approval pipeline failed');
    } finally {
      setApprovingJobId(null);
    }
  }

  async function handlePublishToYouTube(jobId: number) {
    setPublishingJobId(jobId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      await fetch(`/api/astro/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draftTitle,
          youtube_description: draftDescription,
          youtube_tags: draftTags,
          youtube_privacy: draftPrivacy,
          youtube_publish_at: draftPublishAt || null,
        }),
      });

      const res = await fetch('/api/astro/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId,
          privacy: draftPrivacy,
          publishAt: draftPublishAt || null,
        }),
      });
      const data = (await res.json()) as {
        success: boolean;
        youtubeUrl?: string;
        privacyStatus?: string;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'YouTube upload failed');
      }
      setBannerSuccess(
        `Uploaded Job #${jobId} to YouTube (${data.privacyStatus}): ${data.youtubeUrl}`
      );
      await loadJobs(true);
      await loadJobDetail(jobId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'YouTube upload failed');
    } finally {
      setPublishingJobId(null);
    }
  }

  async function handleRenderVideo(jobId: number) {
    setRenderingJobId(jobId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch('/api/astro/render-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      });
      const data = (await res.json()) as {
        success: boolean;
        outputPath?: string;
        totalScenes?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to render video');
      }
      setBannerSuccess(`Job #${jobId} rendered successfully (${data.totalScenes ?? 0} scenes).`);
      await loadJobs(true);
      await loadJobDetail(jobId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to render video');
    } finally {
      setRenderingJobId(null);
    }
  }

  async function handleSaveSceneScript(jobId: number, sceneId: number) {
    setSavingSceneId(sceneId);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await fetch(`/api/astro/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sceneId,
          tamil_script: draftScripts[sceneId] ?? '',
        }),
      });
      const data = (await res.json()) as { success: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save script');
      }
      setBannerSuccess('Scene script saved.');
      await loadJobDetail(jobId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save script');
    } finally {
      setSavingSceneId(null);
    }
  }

  const pendingCount = jobs.filter((j) => j.status === 'PENDING').length;
  const needsReviewCount = jobs.filter(
    (j) => j.status === 'SCRIPT_DONE' && !j.script_approved
  ).length;
  const audioDoneCount = jobs.filter((j) => j.status === 'AUDIO_DONE').length;
  const completedCount = jobs.filter((j) => j.status === 'COMPLETED' || j.status === 'PUBLISHED').length;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              Astro Video Studio
            </h1>
            <p className="text-sm text-zinc-400">
              Tamil Vedic Astrology Transit Detection, Script &amp; TTS Pipeline
            </p>
          </>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium">
            <span className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-zinc-300">
              Total Jobs: {jobs.length}
            </span>
            <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-3 py-1 text-amber-400">
              Pending: {pendingCount}
            </span>
            <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-3 py-1 text-sky-400">
              Needs Review: {needsReviewCount}
            </span>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-emerald-400">
              Audio Ready: {audioDoneCount}
            </span>
            <span className="rounded-full border border-violet-500/25 bg-violet-500/10 px-3 py-1 text-violet-400">
              Completed: {completedCount}
            </span>
            {ytStatus?.connected ? (
              <a
                href="/api/youtube/auth"
                title="Click to reconnect YouTube channel"
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
              >
                YouTube: {ytStatus.channelTitle || 'Connected'}
              </a>
            ) : (
              <a
                href="/api/youtube/auth"
                className="rounded-lg border border-rose-500/40 bg-rose-600/20 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-600/35"
              >
                Connect YouTube
              </a>
            )}
            <button
              type="button"
              onClick={() => void loadJobs(true)}
              disabled={loadingJobs}
              className="rounded-lg border border-blue-500/40 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-300 transition hover:bg-blue-600/35 disabled:opacity-50"
            >
              {loadingJobs ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-6 py-6">
        {/* Step 1: Planetary Transit Check */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/80 p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                1. Planetary Transit Check (Graha Peyarchi)
              </h2>
              <p className="text-sm text-zinc-400">
                Compare sidereal planetary signs between two dates and queue new video jobs.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-400">
                Target Date
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-400">
                Compare With
                <input
                  type="date"
                  value={compareDate}
                  onChange={(e) => setCompareDate(e.target.value)}
                  className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => void handleCheckTransits()}
                disabled={checkingTransits}
                className="rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-orange-500/25 transition hover:from-orange-400 hover:to-amber-400 disabled:opacity-50"
              >
                {checkingTransits ? 'Checking...' : 'Run Transit Check'}
              </button>
            </div>
          </div>

          {checkResult?.detectedChanges && checkResult.detectedChanges.length > 0 && (
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {checkResult.detectedChanges.map((c, idx) => (
                <div
                  key={`${c.planet}-${idx}`}
                  className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs"
                >
                  <div className="font-semibold text-emerald-400">
                    {c.planet} ({c.videoFormat})
                  </div>
                  <div className="text-zinc-300">
                    {c.from} → {c.to}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {needsReviewCount > 0 && (
          <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
            <strong>{needsReviewCount}</strong> transcript(s) ready for astrologer verification.
            Select a <span className="font-mono text-sky-300">SCRIPT_DONE</span> job below to
            review and approve before generating audio &amp; video.
          </div>
        )}

        {bannerError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {bannerError}
          </div>
        )}
        {bannerSuccess && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">
            {bannerSuccess}
          </div>
        )}

        {/* Step 2 & 3: Jobs Queue + Scene Inspector */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Jobs List */}
          <section className="space-y-3 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-100">2. Video Jobs Queue</h2>
              <div className="flex items-center gap-2">
                <select
                  value={newJobFormat}
                  onChange={(e) =>
                    setNewJobFormat(
                      e.target.value as
                        | 'SHORTS_1M'
                        | 'LONG_15M'
                        | 'INDIVIDUAL_12_SHORTS'
                        | 'INDIVIDUAL_12_LONG'
                    )
                  }
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
                >
                  <option value="SHORTS_1M">SHORTS_1M (1 combined scene)</option>
                  <option value="LONG_15M">LONG_15M (14 scenes combined)</option>
                  <option value="INDIVIDUAL_12_SHORTS">12 Individual Rasi Shorts (9:16)</option>
                  <option value="INDIVIDUAL_12_LONG">12 Individual Rasi Videos (16:9)</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleCreateManualJob()}
                  disabled={creatingJob}
                  className="rounded-lg bg-gradient-to-r from-blue-600 to-sky-500 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-blue-500/25 transition hover:from-blue-500 hover:to-sky-400 disabled:opacity-50"
                >
                  {creatingJob ? 'Creating...' : '+ New Daily Job'}
                </button>
              </div>
            </div>
            {loadingJobs && jobs.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
                Loading jobs...
              </div>
            ) : jobs.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
                No video jobs yet. Click &ldquo;+ New Daily Job&rdquo; or run a Planetary Transit Check above.
              </div>
            ) : (
              <div className="space-y-3">
                {jobs.map((job) => {
                  const isSelected = job.id === selectedJobId;
                  const isPreparing = preparingJobIds.includes(job.id);
                  return (
                    <div
                      key={job.id}
                      onClick={() => setSelectedJobId(job.id)}
                      className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                        isSelected
                          ? 'border-amber-500/60 bg-zinc-900 shadow-sm'
                          : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-zinc-500">#{job.id}</span>
                          <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-300">
                            {job.video_format}
                          </span>
                          {job.target_rasi && (
                            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                              {job.target_rasi}
                            </span>
                          )}
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusBadgeClasses(
                              job.status
                            )}`}
                          >
                            {job.status}
                          </span>
                          {job.status === 'SCRIPT_DONE' && !job.script_approved && (
                            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              Verify Transcript
                            </span>
                          )}
                          {Boolean(job.script_approved) && (
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              Approved
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-zinc-500">
                          {job.audio_ready_count}/{job.scenes_count} audio · {formatDuration(job.total_duration_seconds)}
                        </span>
                      </div>

                      <h3 className="mt-2 text-sm font-medium leading-snug text-zinc-100">
                        {job.title || `Job #${job.id}`}
                      </h3>

                      {job.planet_name && (
                        <p className="mt-1 text-xs text-zinc-400">
                          {job.planet_name}: {job.from_rasi} → {job.to_rasi}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handlePrepareVideo(job.id, 'script');
                          }}
                          disabled={isPreparing || approvingJobId === job.id}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-md transition disabled:opacity-50 ${
                            isPreparing
                              ? 'animate-pulse bg-amber-600 shadow-amber-500/25'
                              : 'bg-gradient-to-r from-blue-600 to-indigo-500 shadow-blue-500/25 hover:from-blue-500 hover:to-indigo-400'
                          }`}
                        >
                          {isPreparing
                            ? 'Generating Transcript...'
                            : job.scenes_count > 0
                              ? 'Regenerate Transcript'
                              : 'Generate Transcript'}
                        </button>
                        {job.youtube_url && (
                          <a
                            href={job.youtube_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-xs font-semibold text-violet-300 hover:bg-violet-500/25"
                          >
                            YouTube ({job.youtube_privacy || 'private'})
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Scene Inspector & Audio Player */}
          <section className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                3. Scenes &amp; Audio Preview {selectedJob ? `(Job #${selectedJob.id})` : ''}
              </h2>
              {selectedJob && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedJob.youtube_url && (
                    <a
                      href={selectedJob.youtube_url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-violet-500/50 bg-violet-600/20 px-3 py-1.5 text-xs font-semibold text-violet-300 transition hover:bg-violet-600/35"
                    >
                      View on YouTube
                    </a>
                  )}
                  {selectedJob.output_path && (
                    <a
                      href={selectedJob.output_path}
                      download
                      className="rounded-lg border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-300 transition hover:bg-blue-600/35"
                    >
                      Download MP4
                    </a>
                  )}
                  {selectedJob.output_path && Boolean(selectedJob.script_approved) && (
                    <button
                      type="button"
                      onClick={() => void handlePublishToYouTube(selectedJob.id)}
                      disabled={publishingJobId !== null || !ytStatus?.connected}
                      title={
                        ytStatus?.connected
                          ? 'Upload rendered MP4 to YouTube'
                          : 'Connect YouTube in the header first'
                      }
                      className="rounded-lg bg-gradient-to-r from-rose-600 to-red-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-rose-500/25 transition hover:from-rose-500 hover:to-red-400 disabled:opacity-40"
                    >
                      {publishingJobId === selectedJob.id
                        ? 'Uploading to YouTube...'
                        : selectedJob.youtube_video_id
                          ? 'Re-upload to YouTube'
                          : 'Publish to YouTube'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRenderVideo(selectedJob.id)}
                    disabled={
                      renderingJobId !== null ||
                      preparingJobIds.includes(selectedJob.id) ||
                      approvingJobId !== null ||
                      selectedJob.scenes_count === 0 ||
                      selectedJob.audio_ready_count < selectedJob.scenes_count
                    }
                    className="rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-orange-500/25 transition hover:from-orange-400 hover:to-amber-400 disabled:opacity-40"
                  >
                    {renderingJobId === selectedJob.id
                      ? 'Rendering MP4...'
                      : selectedJob.output_path
                        ? 'Re-render MP4'
                        : 'Render MP4'}
                  </button>
                </div>
              )}
            </div>

            {selectedJob && scenes.length > 0 && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Astrologer Verification &amp; YouTube Settings
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Verify the Tamil scenes below, adjust YouTube metadata/privacy, then approve to generate audio &amp; MP4.
                    </p>
                  </div>
                  {Boolean(selectedJob.script_approved) ? (
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                      Script Verified
                    </span>
                  ) : (
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                      Awaiting Verification
                    </span>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-2">
                    YouTube Title
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-zinc-400 sm:col-span-2">
                    YouTube Description
                    <textarea
                      rows={2}
                      value={draftDescription}
                      onChange={(e) => setDraftDescription(e.target.value)}
                      className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-zinc-400">
                    Tags (comma-separated)
                    <input
                      type="text"
                      value={draftTags}
                      onChange={(e) => setDraftTags(e.target.value)}
                      className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      Privacy
                      <select
                        value={draftPrivacy}
                        onChange={(e) =>
                          setDraftPrivacy(e.target.value as 'private' | 'unlisted' | 'public')
                        }
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                      >
                        <option value="private">Private</option>
                        <option value="unlisted">Unlisted</option>
                        <option value="public">Public</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-zinc-400">
                      Schedule (optional)
                      <input
                        type="datetime-local"
                        value={draftPublishAt}
                        onChange={(e) => setDraftPublishAt(e.target.value)}
                        className="rounded-lg border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleApproveAndGenerate(selectedJob.id, false)}
                    disabled={
                      approvingJobId !== null || preparingJobIds.includes(selectedJob.id)
                    }
                    className="rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-emerald-500/20 transition hover:from-emerald-500 hover:to-teal-400 disabled:opacity-50"
                  >
                    {approvingJobId === selectedJob.id
                      ? 'Approving & Generating Audio/MP4...'
                      : 'Approve Script & Generate Audio + MP4'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApproveAndGenerate(selectedJob.id, true)}
                    disabled={
                      approvingJobId !== null ||
                      preparingJobIds.includes(selectedJob.id) ||
                      !ytStatus?.connected
                    }
                    title={
                      ytStatus?.connected
                        ? 'Approve script, generate audio & MP4, and upload to YouTube'
                        : 'Connect YouTube in the header first'
                    }
                    className="rounded-lg bg-gradient-to-r from-rose-600 to-orange-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-rose-500/20 transition hover:from-rose-500 hover:to-orange-400 disabled:opacity-40"
                  >
                    {approvingJobId === selectedJob.id
                      ? 'Running Full Pipeline...'
                      : 'Approve, Render & Upload to YouTube'}
                  </button>
                </div>
              </div>
            )}

            {selectedJob?.output_path && (
              <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black">
                <video
                  key={selectedJob.output_path}
                  controls
                  preload="metadata"
                  src={selectedJob.output_path}
                  className="max-h-[420px] w-full"
                />
              </div>
            )}

            {!selectedJobId ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
                Select a job on the left to inspect its scenes and play generated Tamil audio.
              </div>
            ) : loadingScenes ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
                Loading scenes...
              </div>
            ) : scenes.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
                No scenes generated for Job #{selectedJobId} yet. Click &ldquo;Generate Script &amp; Audio&rdquo;.
              </div>
            ) : (
              <div className="space-y-4">
                {scenes.map((scene) => (
                  <div
                    key={scene.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-xs font-semibold text-amber-400">
                          Scene {scene.scene_number}
                        </span>
                        <span className="text-sm font-medium text-zinc-100">{scene.rasi_name}</span>
                      </div>
                      <span className="text-xs text-zinc-500">
                        Duration: {formatDuration(scene.duration_seconds)}
                      </span>
                    </div>

                    {scene.audio_path ? (
                      <audio
                        controls
                        preload="none"
                        src={scene.audio_path}
                        className="mt-3 h-9 w-full"
                      />
                    ) : (
                      <p className="mt-2 text-xs text-amber-400">
                        Audio not generated yet.
                      </p>
                    )}

                    <textarea
                      rows={4}
                      value={draftScripts[scene.id] ?? ''}
                      onChange={(e) =>
                        setDraftScripts((prev) => ({ ...prev, [scene.id]: e.target.value }))
                      }
                      className="mt-3 w-full rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />

                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleSaveSceneScript(scene.job_id, scene.id)}
                        disabled={
                          savingSceneId === scene.id ||
                          (draftScripts[scene.id] ?? '') === scene.tamil_script
                        }
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500"
                      >
                        {savingSceneId === scene.id ? 'Saving...' : 'Save Script'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
