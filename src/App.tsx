import { useEffect, useState } from 'react';
import { ProjectData } from './types/engine';
import {
  deleteProjectById,
  duplicateProject,
  hydrateProjectsFromIndexedDb,
  loadAllProjects,
  saveProject,
} from './engine/projectStorage';
import {
  clearUserSession,
  EngineUser,
  getLastActiveProjectId,
  getSavedUserSession,
  hydrateAuthBackup,
  setLastActiveProjectId,
} from './engine/authStorage';
import {
  useAutoFullscreen,
  useLockedPlatformMode,
  useMobileLandscapeLock,
} from './engine/deviceMode';
import { ProjectManager } from './components/ProjectManager';
import { EngineStudio } from './components/EngineStudio';
import { MobileProjectManager } from './components/MobileProjectManager';
import { MobileEngineStudio } from './components/MobileEngineStudio';
import { MobileLandscapeGuard } from './components/MobileLandscapeGuard';
import { AuthScreen } from './components/AuthScreen';
import {
  EditorResourcesIntro,
  ProjectCreationIntro,
  StartupLogoIntro,
} from './components/EngineIntros';
import { StandaloneGamePlayer } from './components/StandaloneGamePlayer';

type AppStage =
  | 'startup_intro'
  | 'auth'
  | 'manager'
  | 'creating_intro'
  | 'editor_loading'
  | 'editor'
  | 'playing_game';

export default function App() {
  const [projects, setProjects] = useState<ProjectData[]>(() =>
    loadAllProjects()
  );
  const [stage, setStage] = useState<AppStage>('startup_intro');
  const [currentUser, setCurrentUser] = useState<EngineUser | null>(() =>
    getSavedUserSession()
  );
  const [lastActiveProjectId, setLastActiveIdState] = useState<string | null>(
    () => getLastActiveProjectId()
  );
  const [pendingProject, setPendingProject] = useState<ProjectData | null>(
    null
  );
  const [activeProject, setActiveProject] = useState<ProjectData | null>(null);

  const platformMode = useLockedPlatformMode();
  const isMobilePortrait = useMobileLandscapeLock(platformMode);
  useAutoFullscreen();

  useEffect(() => {
    document.documentElement.classList.add('dark');

    let mounted = true;
    void (async () => {
      const restoredUser = await hydrateAuthBackup();
      if (mounted && restoredUser) {
        setCurrentUser((prev) => prev || restoredUser);
      }
      const lastId = getLastActiveProjectId();
      if (mounted && lastId) {
        setLastActiveIdState((prev) => prev || lastId);
      }
      const hydratedProjects = await hydrateProjectsFromIndexedDb();
      if (mounted && hydratedProjects && hydratedProjects.length > 0) {
        setProjects(hydratedProjects);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const handleAuthenticated = (user: EngineUser) => {
    setCurrentUser(user);
    setStage('manager');
  };

  const handleLogout = () => {
    clearUserSession();
    setLastActiveProjectId(null);
    setLastActiveIdState(null);
    setCurrentUser(null);
    setActiveProject(null);
    setPendingProject(null);
    setStage('auth');
  };

  const handleCreateProject = (project: ProjectData) => {
    const next = saveProject(project, projects);
    setProjects(next);
    setLastActiveProjectId(project.id);
    setLastActiveIdState(project.id);
    setPendingProject(project);
    setStage('creating_intro');
  };

  const handleOpenProject = (project: ProjectData) => {
    setLastActiveProjectId(project.id);
    setLastActiveIdState(project.id);
    setPendingProject(project);
    setStage('editor_loading');
  };

  const handleRunProject = (project: ProjectData) => {
    setLastActiveProjectId(project.id);
    setLastActiveIdState(project.id);
    setPendingProject(null);
    setActiveProject(project);
    setStage('playing_game');
  };

  const handleDeleteProject = (id: string) => {
    const next = deleteProjectById(id, projects);
    setProjects(next);
    if (lastActiveProjectId === id) {
      setLastActiveProjectId(null);
      setLastActiveIdState(null);
    }
  };

  const handleDuplicateProject = (project: ProjectData) => {
    const next = duplicateProject(project, projects);
    setProjects(next);
  };

  const handleImportProject = (project: ProjectData) => {
    const next = saveProject(project, projects);
    setProjects(next);
    setLastActiveProjectId(project.id);
    setLastActiveIdState(project.id);
    setPendingProject(project);
    setStage('editor_loading');
  };

  const handleSaveActiveProject = (updated: ProjectData) => {
    const next = saveProject(updated, projects);
    setProjects(next);
    setActiveProject(updated);
    setLastActiveProjectId(updated.id);
    setLastActiveIdState(updated.id);
  };

  const handleExitToManager = (updated: ProjectData) => {
    const next = saveProject(updated, projects);
    setProjects(next);
    setLastActiveProjectId(updated.id);
    setLastActiveIdState(updated.id);
    setActiveProject(null);
    setPendingProject(null);
    setStage('manager');
  };

  const handleUpdateProjectFromManager = (updated: ProjectData) => {
    const next = saveProject(updated, projects);
    setProjects(next);
  };

  if (stage === 'startup_intro') {
    return (
      <StartupLogoIntro
        onComplete={() => {
          const saved = currentUser || getSavedUserSession();
          if (saved) {
            setCurrentUser(saved);
            setStage('manager');
          } else {
            setStage('auth');
          }
        }}
      />
    );
  }

  if (stage === 'auth') {
    return (
      <div key="stage_auth" className="px-stage-enter h-full w-full">
        <AuthScreen
          initialUser={currentUser}
          onAuthenticated={handleAuthenticated}
        />
      </div>
    );
  }

  if (stage === 'creating_intro' && pendingProject) {
    return (
      <ProjectCreationIntro
        project={pendingProject}
        onComplete={() => setStage('editor_loading')}
      />
    );
  }

  if (stage === 'editor_loading' && pendingProject) {
    return (
      <EditorResourcesIntro
        project={pendingProject}
        onComplete={() => {
          setActiveProject(pendingProject);
          setPendingProject(null);
          setStage('editor');
        }}
      />
    );
  }

  if (stage === 'playing_game' && activeProject) {
    const player = (
      <StandaloneGamePlayer
        key={`run_${activeProject.id}`}
        project={activeProject}
        onExit={() => {
          setActiveProject(null);
          setStage('manager');
        }}
      />
    );
    if (platformMode === 'mobile') {
      return (
        <MobileLandscapeGuard isPortrait={isMobilePortrait}>
          {player}
        </MobileLandscapeGuard>
      );
    }
    return player;
  }

  if (stage === 'editor' && activeProject) {
    if (platformMode === 'mobile') {
      return (
        <MobileLandscapeGuard isPortrait={isMobilePortrait}>
          <div key={`mob_wrap_${activeProject.id}`} className="px-stage-enter h-full w-full">
            <MobileEngineStudio
              key={`mob_${activeProject.id}`}
              project={activeProject}
              onSaveProject={handleSaveActiveProject}
              onExitToManager={handleExitToManager}
            />
          </div>
        </MobileLandscapeGuard>
      );
    }

    return (
      <div key={`pc_wrap_${activeProject.id}`} className="px-stage-enter h-full w-full">
        <EngineStudio
          key={`pc_${activeProject.id}`}
          project={activeProject}
          onSaveProject={handleSaveActiveProject}
          onExitToManager={handleExitToManager}
        />
      </div>
    );
  }

  if (platformMode === 'mobile') {
    return (
      <MobileLandscapeGuard isPortrait={isMobilePortrait}>
        <div key="stage_mob_mgr" className="px-stage-enter h-full w-full">
          <MobileProjectManager
            projects={projects}
            currentUser={currentUser}
            lastActiveProjectId={lastActiveProjectId}
            onLogout={handleLogout}
            onOpenProject={handleOpenProject}
            onRunProject={handleRunProject}
            onCreateProject={handleCreateProject}
            onUpdateProject={handleUpdateProjectFromManager}
            onDeleteProject={handleDeleteProject}
            onDuplicateProject={handleDuplicateProject}
            onImportProject={handleImportProject}
          />
        </div>
      </MobileLandscapeGuard>
    );
  }

  return (
    <div key="stage_pc_mgr" className="px-stage-enter h-full w-full">
      <ProjectManager
        projects={projects}
        currentUser={currentUser}
        onLogout={handleLogout}
        onOpenProject={handleOpenProject}
        onRunProject={handleRunProject}
        onCreateProject={handleCreateProject}
        onUpdateProject={handleUpdateProjectFromManager}
        onDeleteProject={handleDeleteProject}
        onDuplicateProject={handleDuplicateProject}
        onImportProject={handleImportProject}
      />
    </div>
  );
}
