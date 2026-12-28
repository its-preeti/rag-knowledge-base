import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface Workspace {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
}

interface WorkspaceState {
  currentWorkspace: Workspace | null;
  workspaces: Workspace[];
  setCurrentWorkspace: (workspace: Workspace) => void;
  setWorkspaces: (workspaces: Workspace[]) => void;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      currentWorkspace: null,
      workspaces: [],

      setCurrentWorkspace: (workspace) =>
        set({ currentWorkspace: workspace }),

      setWorkspaces: (workspaces) => {
        const currentWorkspace = get().currentWorkspace;

        // Keep current workspace if it still exists in database
        const validWorkspace = workspaces.find(
          (ws) => ws.id === currentWorkspace?.id
        );

        // Otherwise select default workspace or first available workspace
        const nextWorkspace =
          validWorkspace ||
          workspaces.find((ws) => ws.isDefault) ||
          workspaces[0] ||
          null;

        set({
          workspaces,
          currentWorkspace: nextWorkspace,
        });
      },
    }),
    {
      name: 'workspace-storage',
      partialize: (state) => ({
        currentWorkspace: state.currentWorkspace,
      }),
    }
  )
);
