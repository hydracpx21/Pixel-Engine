import React, { useState } from 'react';
import { FileText, Shield, X } from 'lucide-react';

export type LegalDoc = 'terms' | 'privacy';
export type LegalLang = 'en' | 'pt';

interface LegalModalProps {
  open: boolean;
  initialDoc?: LegalDoc;
  initialLang?: LegalLang;
  onClose: () => void;
}

const TERMS = {
  en: {
    title: 'Terms of Use',
    updated: 'Last updated: December 5, 2026',
    sections: [
      {
        heading: '1. Acceptance',
        body: 'By installing or using Pixel Studio Pictures ("the App"), you agree to these Terms of Use. If you do not agree, do not use the App.',
      },
      {
        heading: '2. License',
        body: 'Pixel Studio Pictures grants you a personal, non-exclusive, non-transferable license to use the App to create, edit, export and run your own projects. You may publish games and content you create with the App.',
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
  },
  pt: {
    title: 'Termos de Uso',
    updated: 'Última atualização: 5 de dezembro de 2026',
    sections: [
      {
        heading: '1. Aceitação',
        body: 'Ao instalar ou usar o Pixel Studio Pictures ("o Aplicativo"), você concorda com estes Termos de Uso. Se não concordar, não use o Aplicativo.',
      },
      {
        heading: '2. Licença',
        body: 'O Pixel Studio Pictures concede a você uma licença pessoal, não exclusiva e intransferível para usar o Aplicativo na criação, edição, exportação e execução dos seus próprios projetos. Você pode publicar jogos e conteúdos criados com o Aplicativo.',
      },
      {
        heading: '3. Seu conteúdo',
        body: 'Você mantém todos os direitos sobre os projetos, códigos, modelos, texturas, áudios e demais recursos que criar ou importar. Você é responsável por possuir as licenças necessárias para qualquer recurso de terceiros que importar, incluindo modelos do Blender, texturas e áudios.',
      },
      {
        heading: '4. Uso aceitável',
        body: 'Você não pode usar o Aplicativo para criar ou distribuir conteúdo ilegal, malware ou conteúdo que viole direitos de terceiros. Você não pode fazer engenharia reversa nem redistribuir o Aplicativo como se fosse seu.',
      },
      {
        heading: '5. Backups',
        body: 'Os projetos e recursos são armazenados localmente no seu dispositivo. Você é responsável por manter backups. Limpar os dados do navegador, desinstalar o Aplicativo ou perder o dispositivo pode apagar seus projetos permanentemente.',
      },
      {
        heading: '6. Componentes de código aberto',
        body: 'O Aplicativo inclui softwares de código aberto como React, PlayCanvas, Three.js e Capacitor. Esses componentes permanecem sob suas respectivas licenças e avisos de copyright.',
      },
      {
        heading: '7. Sem garantias',
        body: 'O Aplicativo é fornecido "como está" e "conforme disponível", sem garantias de qualquer tipo. Na máxima extensão permitida por lei, os autores não se responsabilizam por projetos perdidos, lucros cessantes ou danos indiretos.',
      },
      {
        heading: '8. Alterações',
        body: 'Estes termos podem ser atualizados conforme o Aplicativo evoluir. A versão mais recente está sempre disponível no Aplicativo. O uso contínuo após uma atualização significa que você aceita os termos revisados.',
      },
      {
        heading: '9. Contato',
        body: 'Dúvidas sobre estes termos podem ser enviadas pelo repositório do projeto em github.com/hydracpx21/Pixel-Engine.',
      },
    ],
  },
} as const;

const PRIVACY = {
  en: {
    title: 'Privacy Policy',
    updated: 'Last updated: December 5, 2026',
    sections: [
      {
        heading: '1. Summary',
        body: 'Pixel Studio Pictures is a local-first game development app. Your projects and assets stay on your device. There are no accounts on our servers, no advertising and no analytics tracking.',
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
  },
  pt: {
    title: 'Política de Privacidade',
    updated: 'Última atualização: 5 de dezembro de 2026',
    sections: [
      {
        heading: '1. Resumo',
        body: 'O Pixel Studio Pictures é um aplicativo de criação de jogos que prioriza o armazenamento local. Seus projetos e recursos ficam no seu dispositivo. Não há contas nos nossos servidores, anúncios nem rastreamento por analytics.',
      },
      {
        heading: '2. Dados armazenados no seu dispositivo',
        body: 'Projetos, cenas, scripts, materiais, texturas, modelos, áudios e preferências são armazenados no armazenamento do seu navegador/dispositivo (IndexedDB e localStorage). Esses dados não são enviados para nós.',
      },
      {
        heading: '3. Conta e perfil local',
        body: 'O perfil local opcional (nome e e-mail) é armazenado apenas no seu dispositivo para personalizar o workspace. Ele não é enviado a nenhum servidor.',
      },
      {
        heading: '4. Verificação de atualizações',
        body: 'O aplicativo Android pode consultar a API pública de Releases do GitHub do repositório Pixel-Engine para verificar se existe uma versão mais recente. Essa requisição envia apenas informações padrão de rede (como endereço IP e user agent) ao GitHub. Nenhum dado de projeto é enviado. Consulte a declaração de privacidade do GitHub para detalhes.',
      },
      {
        heading: '5. Serviços de terceiros',
        body: 'O Aplicativo não inclui anúncios, SDKs de analytics nem relatórios de falhas. Abrir links externos (por exemplo, para baixar uma atualização ou ver o repositório) usa o navegador do dispositivo e é regido pela política do site de destino.',
      },
      {
        heading: '6. Permissões',
        body: 'O aplicativo Android solicita acesso à internet para a verificação de atualizações. As importações de arquivos usam o seletor do sistema, e o Aplicativo lê apenas os arquivos que você escolher explicitamente.',
      },
      {
        heading: '7. Crianças',
        body: 'O Aplicativo não é direcionado a crianças menores de 13 anos. Não coletamos intencionalmente dados pessoais de crianças.',
      },
      {
        heading: '8. Suas escolhas',
        body: 'Você pode apagar todos os dados locais limpando o armazenamento do Aplicativo ou desinstalando-o. Como os dados são locais, a exclusão é permanente, a menos que você tenha exportado um backup.',
      },
      {
        heading: '9. Alterações e contato',
        body: 'Esta política pode ser atualizada conforme o Aplicativo evoluir. Dúvidas podem ser enviadas por github.com/hydracpx21/Pixel-Engine.',
      },
    ],
  },
} as const;

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialDoc = 'terms',
  initialLang = 'en',
  onClose,
}) => {
  const [doc, setDoc] = useState<LegalDoc>(initialDoc);
  const [lang, setLang] = useState<LegalLang>(initialLang);

  if (!open) return null;

  const content = doc === 'terms' ? TERMS[lang] : PRIVACY[lang];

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

        <div className="px-4 sm:px-6 py-3 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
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
              {lang === 'en' ? 'Terms of Use' : 'Termos de Uso'}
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
              {lang === 'en' ? 'Privacy Policy' : 'Política de Privacidade'}
            </button>
          </div>
          <div className="inline-flex rounded-[3px] border border-white/15 overflow-hidden shrink-0">
            {(['en', 'pt'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={`px-2.5 h-7 text-[11px] uppercase cursor-pointer ${
                  lang === code
                    ? 'bg-white text-[#070709] font-semibold'
                    : 'bg-[#111116] text-zinc-300 hover:text-white'
                }`}
              >
                {code}
              </button>
            ))}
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
            Pixel Studio Pictures · github.com/hydracpx21/Pixel-Engine
          </p>
        </div>
      </div>
    </div>
  );
};
