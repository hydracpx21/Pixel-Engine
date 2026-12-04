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
} from './engine/deviceMode';
import { ProjectManager } from './components/ProjectManager';
import { EngineStudio } from './components/EngineStudio';
import { MobileProjectManager } from './components/MobileProjectManager';
import { MobileEngineStudio } from './components/MobileEngineStudio';
import { AuthScreen } from './components/AuthScreen';
import {
  EditorResourcesIntro,
  ProjectCreationIntro,
  StartupLogoIntro,
} from './components/EngineIntros';

type AppStage =
  | 'startup_intro'
  | 'auth'
  | 'manager'
  | 'creating_intro'
  | 'editor_loading'
  | 'editor';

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
      <AuthScreen
        initialUser={currentUser}
        onAuthenticated={handleAuthenticated}
      />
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

  if (stage === 'editor' && activeProject) {
    if (platformMode === 'mobile') {
      return (
        <MobileEngineStudio
          key={`mob_${activeProject.id}`}
          project={activeProject}
          onSaveProject={handleSaveActiveProject}
          onExitToManager={handleExitToManager}
        />
      );
    }

    return (
      <EngineStudio
        key={`pc_${activeProject.id}`}
        project={activeProject}
        onSaveProject={handleSaveActiveProject}
        onExitToManager={handleExitToManager}
      />
    );
  }

  if (platformMode === 'mobile') {
    return (
      <MobileProjectManager
        projects={projects}
        currentUser={currentUser}
        lastActiveProjectId={lastActiveProjectId}
        onLogout={handleLogout}
        onOpenProject={handleOpenProject}
        onCreateProject={handleCreateProject}
        onUpdateProject={handleUpdateProjectFromManager}
        onDeleteProject={handleDeleteProject}
        onDuplicateProject={handleDuplicateProject}
        onImportProject={handleImportProject}
      />
    );
  }

  return (
    <ProjectManager
      projects={projects}
      currentUser={currentUser}
      onLogout={handleLogout}
      onOpenProject={handleOpenProject}
      onCreateProject={handleCreateProject}
      onUpdateProject={handleUpdateProjectFromManager}
      onDeleteProject={handleDeleteProject}
      onDuplicateProject={handleDuplicateProject}
      onImportProject={handleImportProject}
    />
  );
}
