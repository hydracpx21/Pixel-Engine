import React, { useState } from 'react';
import { FileText, Shield, X } from 'lucide-react';

export type LegalDoc = 'terms' | 'privacy';

interface LegalModalProps {
  open: boolean;
  initialDoc?: LegalDoc;
  onClose: () => void;
}

const TERMS = {
  title: 'Terms of Use',
  updated: 'Last updated: December 5, 2026',
  sections: [
    {
      heading: '1. Acceptance',
      body: 'By installing or using Pixel Engine ("the App"), you agree to these Terms of Use. If you do not agree, do not use the App.',
    },
    {
      heading: '2. License',
      body: 'Pixel Engine grants you a personal, non-exclusive, non-transferable license to use the App to create, edit, export and run your own projects. You may publish games and content you create with the App.',
    },
    {
      heading: '3. Your content',
      body: 'You keep all rights to the projects, code, models, textures, audio and other assets you create or import. You are responsible for having the necessary licenses for any third-party asset you import, including Blender models, textures and audio.',
    },
    {
      heading: '4. Acceptable use',
      body: 'You may not use the App to create or distribute illegal content, malware, or content that infringes the rights of others. You may not reverse engineer or redistribute the App as your own product.',
    },
    {
      heading: '5. Backups',
      body: 'Projects and assets are stored locally on your device. You are responsible for keeping backups. Clearing browser data, uninstalling the App or losing the device can permanently delete your projects.',
    },
    {
      heading: '6. Open-source components',
      body: 'The App includes open-source software such as React, PlayCanvas, Three.js and Capacitor. Those components remain under their respective licenses and copyright notices.',
    },
    {
      heading: '7. No warranty',
      body: 'The App is provided "as is" and "as available", without warranties of any kind. To the maximum extent permitted by law, the authors are not liable for lost projects, lost profits or any indirect damages.',
    },
    {
      heading: '8. Changes',
      body: 'These terms may be updated as the App evolves. The latest version is always available in the App. Continued use after an update means you accept the revised terms.',
    },
    {
      heading: '9. Contact',
      body: 'Questions about these terms can be sent through the project repository at github.com/hydracpx21/Pixel-Engine.',
    },
  ],
};

const PRIVACY = {
  title: 'Privacy Policy',
  updated: 'Last updated: December 5, 2026',
  sections: [
    {
      heading: '1. Summary',
      body: 'Pixel Engine is a local-first game development app. Your projects and assets stay on your device. There are no accounts on our servers, no advertising and no analytics tracking.',
    },
    {
      heading: '2. Data stored on your device',
      body: 'Projects, scenes, scripts, materials, textures, models, audio and preferences are stored in your browser/device storage (IndexedDB and localStorage). This data is not uploaded to us.',
    },
    {
      heading: '3. Account and local profile',
      body: 'The optional local profile (name and e-mail) is stored only on your device to personalize the workspace. It is not sent to a server.',
    },
    {
      heading: '4. Update check',
      body: 'The Android app may contact the public GitHub Releases API for the Pixel-Engine repository to check whether a newer version exists. This request sends only standard network information (such as your IP address and user agent) to GitHub. No project data is sent. See GitHub\'s privacy statement for details.',
    },
    {
      heading: '5. Third-party services',
      body: 'The App does not include ads, analytics SDKs or crash reporters. Opening external links (for example, to download an update or view the repository) uses your device browser and is governed by the destination site\'s policy.',
    },
    {
      heading: '6. Permissions',
      body: 'The Android app requests internet access for the update check. File imports use the system file picker, and the App only reads the files you explicitly choose.',
    },
    {
      heading: '7. Children',
      body: 'The App is not directed at children under 13. We do not knowingly collect personal data from children.',
    },
    {
      heading: '8. Your choices',
      body: 'You can delete all local data by clearing the App storage or uninstalling the App. Because data is local, deleting it is permanent unless you exported a backup.',
    },
    {
      heading: '9. Changes and contact',
      body: 'This policy may be updated as the App evolves. Questions can be sent through github.com/hydracpx21/Pixel-Engine.',
    },
  ],
};

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialDoc = 'terms',
  onClose,
}) => {
  const [doc, setDoc] = useState<LegalDoc>(initialDoc);

  if (!open) return null;

  const content = doc === 'terms' ? TERMS : PRIVACY;

  return (
    <div className="px-modal-backdrop fixed inset-0 z-[80] bg-black/85 flex items-center justify-center p-3 sm:p-6">
      <div className="px-modal-enter w-full max-w-2xl max-h-[90dvh] bg-[#0C0C10] border border-white/15 rounded-xl overflow-hidden shadow-2xl flex flex-col">
        <header className="px-4 sm:px-6 py-3 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {doc === 'terms' ? (
              <FileText className="w-4 h-4 text-zinc-300 shrink-0" />
            ) : (
              <Shield className="w-4 h-4 text-zinc-300 shrink-0" />
            )}
            <h2 className="font-display text-sm sm:text-base font-semibold text-white truncate">
              {content.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="px-4 sm:px-6 py-3 border-b border-white/10 flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-[3px] border border-white/15 overflow-hidden">
            <button
              type="button"
              onClick={() => setDoc('terms')}
              className={`px-2.5 h-7 text-[11px] cursor-pointer ${
                doc === 'terms'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'bg-[#111116] text-zinc-300 hover:text-white'
              }`}
            >
              Terms of Use
            </button>
            <button
              type="button"
              onClick={() => setDoc('privacy')}
              className={`px-2.5 h-7 text-[11px] border-l border-white/15 cursor-pointer ${
                doc === 'privacy'
                  ? 'bg-white text-[#070709] font-semibold'
                  : 'bg-[#111116] text-zinc-300 hover:text-white'
              }`}
            >
              Privacy Policy
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-6 py-5 overflow-y-auto text-[13px] text-zinc-300 leading-relaxed flex flex-col gap-4">
          <p className="text-[11px] text-zinc-500">{content.updated}</p>
          {content.sections.map((section) => (
            <section key={section.heading}>
              <h3 className="text-white font-semibold text-xs mb-1">{section.heading}</h3>
              <p>{section.body}</p>
            </section>
          ))}
          <p className="text-[11px] text-zinc-500 pt-2 border-t border-white/10">
            Pixel Engine · github.com/hydracpx21/Pixel-Engine
          </p>
        </div>
      </div>
    </div>
  );
};
