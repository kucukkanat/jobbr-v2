import { useEffect, useRef, useState, useCallback } from 'preact/hooks';
import { useLiveQuery } from '@/ui/hooks/useLiveQuery';
import { applicationRepo, briefRepo, compatibilityRepo, coverLetterRepo, jdRepo, mockRepo, resumeRepo } from '@/lib/storage/repos';
import { emptyResumeDocument, nowIso, pickDocument } from '@/lib/domain/factories';
import type { Application, CompatibilityReport, ID, JDSnapshot, ResumeDocument } from '@/lib/domain/types';

export interface AppData {
  app: Application | undefined;
  jd: JDSnapshot | undefined;
  /** The user's default résumé — the candidate background for prep & cover letters. */
  resume: ResumeDocument;
  loading: boolean;
  reload: () => void;
  updateApp: (patch: Partial<Application>) => Promise<void>;
}

/** Load an application together with its JD snapshot and the default résumé. */
export function useAppData(appId: ID): AppData {
  const [app, setApp] = useState<Application>();
  const [jd, setJd] = useState<JDSnapshot>();
  const [resume, setResume] = useState<ResumeDocument>(emptyResumeDocument());
  const [loading, setLoading] = useState(true);
  const requestSeq = useRef(0);

  const load = useCallback(
    (showLoading: boolean) => {
      const requestId = requestSeq.current + 1;
      requestSeq.current = requestId;
      if (showLoading) setLoading(true);
      void (async () => {
        const [a, defaultResume] = await Promise.all([applicationRepo.get(appId), resumeRepo.getDefault()]);
        const nextJd = a?.jdSnapshotId != null ? await jdRepo.get(a.jdSnapshotId) : await jdRepo.forApplication(appId);
        if (requestSeq.current !== requestId) return;
        setApp(a);
        setResume(defaultResume ? pickDocument(defaultResume) : emptyResumeDocument());
        setJd(nextJd);
        setLoading(false);
      })();
    },
    [appId],
  );

  const reload = useCallback(() => load(false), [load]);

  const updateApp = useCallback(
    async (patch: Partial<Application>) => {
      setApp((current) => (current?.id === appId ? { ...current, ...patch, updatedAt: nowIso() } : current));
      await applicationRepo.update(appId, patch);
    },
    [appId],
  );

  useEffect(() => {
    load(true);
    return () => {
      requestSeq.current += 1;
    };
  }, [load]);

  return { app, jd, resume, loading, reload, updateApp };
}

export interface AppArtifacts {
  report: CompatibilityReport | undefined;
  resume: boolean;
  cover: boolean;
  brief: boolean;
  mock: boolean;
}

/** What this application has already produced — live, so work done on any tab
 *  immediately lights up the tab dots, toolkit chips, and overview fit ring. */
export function useAppArtifacts(appId: ID): AppArtifacts | undefined {
  return useLiveQuery<AppArtifacts>(async () => {
    const [report, overlay, cover, brief, mocks] = await Promise.all([
      compatibilityRepo.forApplication(appId),
      resumeRepo.overlayFor(appId),
      coverLetterRepo.forApplication(appId),
      briefRepo.forApplication(appId),
      mockRepo.countForApplication(appId),
    ]);
    return { report, resume: overlay != null, cover: cover != null, brief: brief != null, mock: mocks > 0 };
  }, [appId]);
}
