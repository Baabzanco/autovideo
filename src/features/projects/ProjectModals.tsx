import {useEffect, useState} from 'react';
import {
  Button,
  IconAlert,
  IconFolderOpen,
  IconRefresh,
  IconTrash,
  IconX,
} from '../../components/ui';
import {
  fetchProjects,
  slugifyProjectId,
  type ProjectSummaryDto,
} from '../../services/projectApi';
import {useProjectStore} from '../../store/projectStore';

export type ProjectModalMode =
  | null
  | 'new'
  | 'open'
  | 'save-as'
  | 'duplicate'
  | 'confirm-close';

interface ProjectModalsProps {
  mode: ProjectModalMode;
  onCloseModal: () => void;
}

export function ProjectModals({mode, onCloseModal}: ProjectModalsProps) {
  const activeProjectId = useProjectStore((state) => state.projectId);
  const activeProjectName = useProjectStore((state) => state.settings.name);
  const isDirty = useProjectStore((state) => state.isDirty);
  const newProject = useProjectStore((state) => state.newProject);
  const openProject = useProjectStore((state) => state.openProject);
  const saveProject = useProjectStore((state) => state.saveProject);
  const saveAsProject = useProjectStore((state) => state.saveAsProject);
  const duplicateProject = useProjectStore((state) => state.duplicateProject);
  const closeProject = useProjectStore((state) => state.closeProject);
  const deleteProject = useProjectStore((state) => state.deleteProject);

  const [projects, setProjects] = useState<ProjectSummaryDto[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [nameInput, setNameInput] = useState('');
  const [idInput, setIdInput] = useState('');
  const [idManuallyEdited, setIdManuallyEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const refreshProjects = async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const list = await fetchProjects();
      setProjects(list);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Failed to list projects.');
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    setFormError(null);
    setConfirmDeleteId(null);
    setIdManuallyEdited(false);

    if (mode === 'open') {
      void refreshProjects();
    } else if (mode === 'new') {
      const defaultName = 'Untitled Project';
      setNameInput(defaultName);
      setIdInput(`project-${Date.now().toString(36)}`);
    } else if (mode === 'save-as' || mode === 'duplicate') {
      const nextName = `${activeProjectName} Copy`;
      setNameInput(nextName);
      setIdInput(slugifyProjectId(nextName));
    }
  }, [mode, activeProjectName]);

  if (!mode) return null;

  const handleNameChange = (value: string) => {
    setNameInput(value);
    if (!idManuallyEdited) {
      setIdInput(slugifyProjectId(value));
    }
  };

  const handleSubmitForm = async () => {
    const cleanName = nameInput.trim();
    const cleanId = idInput.trim();
    if (!cleanName) {
      setFormError('Project name is required.');
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanId)) {
      setFormError('Project ID must use 1–64 alphanumeric, dash, or underscore characters.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'new') {
        const ok = await newProject({projectId: cleanId, name: cleanName});
        if (ok) onCloseModal();
        else setFormError(useProjectStore.getState().projectFeedback?.message ?? 'Create failed.');
      } else if (mode === 'save-as') {
        const ok = await saveAsProject(cleanId, cleanName);
        if (ok) onCloseModal();
        else setFormError(useProjectStore.getState().projectFeedback?.message ?? 'Save As failed.');
      } else if (mode === 'duplicate') {
        const createdId = await duplicateProject(cleanId, cleanName);
        if (createdId) onCloseModal();
        else setFormError(useProjectStore.getState().projectFeedback?.message ?? 'Duplicate failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-[var(--studio-radius-md)] border border-[var(--studio-border-strong)] bg-[var(--studio-bg-panel)] shadow-2xl overflow-hidden flex flex-col">
        <div className="h-10 px-4 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--studio-text-primary)]">
            {mode === 'new'
              ? 'New Project'
              : mode === 'open'
                ? 'Open Project'
                : mode === 'save-as'
                  ? 'Save Project As'
                  : mode === 'duplicate'
                    ? 'Duplicate Project'
                    : 'Close Project'}
          </span>
          <button
            type="button"
            onClick={onCloseModal}
            aria-label="Close dialog"
            className="text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] p-1"
          >
            <IconX size={14} />
          </button>
        </div>

        {mode === 'open' ? (
          <div className="p-4 flex flex-col gap-3 max-h-[70vh]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[var(--studio-text-muted)]">
                Saved projects in workspace (`projects/`)
              </span>
              <Button
                variant="ghost"
                size="sm"
                leadingIcon={<IconRefresh size={12} />}
                disabled={loadingList}
                onClick={() => void refreshProjects()}
              >
                Refresh
              </Button>
            </div>

            {listError ? (
              <div className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                {listError}
              </div>
            ) : null}

            <div className="flex-1 min-h-[160px] max-h-[340px] overflow-y-auto flex flex-col gap-2 pr-1">
              {loadingList ? (
                <div className="text-xs text-[var(--studio-text-muted)] py-8 text-center">
                  Loading projects...
                </div>
              ) : projects.length === 0 ? (
                <div className="text-xs text-[var(--studio-text-muted)] py-8 text-center">
                  No saved projects found yet.
                </div>
              ) : (
                projects.map((proj) => {
                  const isActive = proj.projectId === activeProjectId;
                  const isConfirming = confirmDeleteId === proj.projectId;
                  return (
                    <div
                      key={proj.projectId}
                      className={`rounded-[var(--studio-radius-sm)] border p-2.5 flex flex-col gap-2 ${
                        isActive
                          ? 'border-[var(--studio-accent)] bg-[var(--studio-bg-elevated)]'
                          : 'border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-[var(--studio-text-primary)] truncate">
                              {proj.name}
                            </span>
                            {isActive ? (
                              <span className="font-mono text-[10px] text-sky-400">ACTIVE</span>
                            ) : null}
                          </div>
                          <div className="font-mono text-[10px] text-[var(--studio-text-muted)] mt-0.5">
                            {proj.projectId} · {proj.width}×{proj.height} · {proj.fps}fps ·{' '}
                            {proj.clipCount} clips · {proj.assetCount} assets
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            variant="primary"
                            size="sm"
                            leadingIcon={<IconFolderOpen size={12} />}
                            onClick={async () => {
                              const ok = await openProject(proj.projectId);
                              if (ok) onCloseModal();
                            }}
                          >
                            Open
                          </Button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteId(isConfirming ? null : proj.projectId)
                            }
                            aria-label={`Delete project ${proj.name}`}
                            className="p-1.5 text-[var(--studio-text-muted)] hover:text-red-400"
                          >
                            <IconTrash size={12} />
                          </button>
                        </div>
                      </div>

                      {proj.missingAssetCount > 0 ? (
                        <div className="flex items-center gap-1.5 text-[10px] text-amber-300">
                          <IconAlert size={11} />
                          <span>{proj.missingAssetCount} missing asset file(s) on disk</span>
                        </div>
                      ) : null}

                      {isConfirming ? (
                        <div className="pt-1.5 border-t border-[var(--studio-border-subtle)] flex items-center justify-between gap-2">
                          <span className="text-[11px] text-red-200">
                            Delete project folder and all assets?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="primary"
                              size="sm"
                              className="!bg-red-600 hover:!bg-red-500"
                              onClick={async () => {
                                setConfirmDeleteId(null);
                                await deleteProject(proj.projectId);
                                void refreshProjects();
                              }}
                            >
                              Confirm Delete
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : mode === 'confirm-close' ? (
          <div className="p-4 flex flex-col gap-4">
            <p className="text-xs text-[var(--studio-text-secondary)]">
              {isDirty
                ? `"${activeProjectName}" has unsaved changes. Save before closing?`
                : `Close "${activeProjectName}"?`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={onCloseModal}>
                Cancel
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  closeProject();
                  onCloseModal();
                }}
              >
                Close Without Saving
              </Button>
              {isDirty ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    const ok = await saveProject();
                    setSubmitting(false);
                    if (ok) {
                      closeProject();
                      onCloseModal();
                    }
                  }}
                >
                  Save & Close
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="p-4 flex flex-col gap-3">
            {formError ? (
              <div className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                {formError}
              </div>
            ) : null}

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Project Name
              </span>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => handleNameChange(e.target.value)}
                className="h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Project Folder ID (`projects/&lt;id&gt;/`)
              </span>
              <input
                type="text"
                value={idInput}
                onChange={(e) => {
                  setIdManuallyEdited(true);
                  setIdInput(e.target.value);
                }}
                className="h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={onCloseModal}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={submitting}
                onClick={() => void handleSubmitForm()}
              >
                {submitting
                  ? 'Working...'
                  : mode === 'new'
                    ? 'Create Project'
                    : mode === 'save-as'
                      ? 'Save As'
                      : 'Duplicate'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
