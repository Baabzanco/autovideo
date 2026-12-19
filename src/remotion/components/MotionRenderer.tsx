import * as ReactNamespace from 'react';
import {Component, useEffect, useMemo, useState, type ReactNode} from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as RemotionNamespace from 'remotion';
import {AbsoluteFill, continueRender, delayRender} from 'remotion';
import {
  getMotionComponentSync,
  resolveMotionComponent,
  type MotionComponent,
} from '../../services/motionRegistry';
import {resolveMediaUrl} from '../../types/media';
import type {MotionDefinition} from '../../types/motion';

(
  globalThis as typeof globalThis & {
    __STUDIO_MOTION_RUNTIME__?: {
      react: typeof ReactNamespace;
      jsxRuntime: typeof ReactJsxRuntime;
      remotion: typeof RemotionNamespace;
    };
  }
).__STUDIO_MOTION_RUNTIME__ = {
  react: ReactNamespace,
  jsxRuntime: ReactJsxRuntime,
  remotion: RemotionNamespace,
};

class MotionErrorBoundary extends Component<
  {children: ReactNode; motionName: string},
  {errorMessage: string | null}
> {
  state = {errorMessage: null as string | null};

  static getDerivedStateFromError(error: Error) {
    return {errorMessage: error.message || 'Failed to render motion.'};
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <AbsoluteFill
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fca5a5',
            fontSize: 18,
            padding: 24,
            textAlign: 'center',
          }}
        >
          Motion error ({this.props.motionName}): {this.state.errorMessage}
        </AbsoluteFill>
      );
    }
    return this.props.children;
  }
}

export type MotionRendererProps = {
  motion: MotionDefinition;
  motionProps?: Record<string, unknown>;
  assetBaseUrl?: string;
};

export function MotionRenderer({
  motion,
  motionProps = {},
  assetBaseUrl = '',
}: MotionRendererProps) {
  const [ResolvedComponent, setResolvedComponent] = useState<MotionComponent | null>(() =>
    getMotionComponentSync(motion.id),
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const syncComp = getMotionComponentSync(motion.id);
    if (syncComp && motion.isBuiltIn) {
      setResolvedComponent(() => syncComp);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    const handle = delayRender(`Loading motion ${motion.id}`);

    resolveMotionComponent(motion, !motion.isBuiltIn, assetBaseUrl)
      .then((comp) => {
        if (!cancelled) {
          setResolvedComponent(() => comp);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load motion.');
        }
      })
      .finally(() => {
        continueRender(handle);
      });

    return () => {
      cancelled = true;
    };
  }, [motion, assetBaseUrl]);

  const resolvedMotionProps = useMemo(() => {
    if (!assetBaseUrl) return motionProps;
    let changed = false;
    const next: Record<string, unknown> = {...motionProps};
    for (const field of motion.configSchema) {
      if (field.type === 'file') {
        const raw = next[field.key];
        if (typeof raw === 'string' && raw.trim()) {
          const resolved = resolveMediaUrl(raw, assetBaseUrl);
          if (resolved !== raw) {
            next[field.key] = resolved;
            changed = true;
          }
        }
      }
    }
    return changed ? next : motionProps;
  }, [motion.configSchema, motionProps, assetBaseUrl]);

  if (loadError) {
    return (
      <AbsoluteFill
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#fca5a5',
          fontSize: 18,
          padding: 24,
        }}
      >
        {loadError}
      </AbsoluteFill>
    );
  }

  if (!ResolvedComponent) {
    return null;
  }

  return (
    <MotionErrorBoundary motionName={motion.name}>
      <ResolvedComponent {...resolvedMotionProps} />
    </MotionErrorBoundary>
  );
}
