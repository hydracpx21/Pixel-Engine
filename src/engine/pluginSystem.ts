import JSZip from 'jszip';
import {
  EnginePluginAsset,
  EnginePluginFile,
  EnginePluginLanguage,
  GameObject,
  GeometryKind,
  MaterialAsset,
  Vec3Tuple,
} from '../types/engine';

export interface ParsedGodotPluginCfg {
  name: string;
  description: string;
  author: string;
  version: string;
  script: string;
}

export interface RegisteredPluginToolItem {
  id: string;
  pluginId: string;
  pluginName: string;
  label: string;
  run: () => void;
}

export interface RegisteredPluginCustomType {
  pluginId: string;
  name: string;
  baseType: string;
  geometry: GeometryKind;
}

export interface RegisteredPluginAutoload {
  pluginId: string;
  name: string;
  path: string;
}

export interface PluginRuntimeRegistry {
  tools: RegisteredPluginToolItem[];
  customTypes: RegisteredPluginCustomType[];
  autoloads: RegisteredPluginAutoload[];
  teardowns: (() => void)[];
}

export interface EditorPluginHostBridge {
  getSceneObjects: () => GameObject[];
  getSelectedObject: () => GameObject | null;
  spawnObject: (opts: {
    name?: string;
    geometry?: GeometryKind;
    position?: Partial<Vec3Tuple>;
    rotation?: Partial<Vec3Tuple>;
    scale?: Partial<Vec3Tuple>;
    color?: string;
    tag?: string;
  }) => string;
  updateObject: (
    id: string,
    patch: {
      name?: string;
      position?: Partial<Vec3Tuple>;
      rotation?: Partial<Vec3Tuple>;
      scale?: Partial<Vec3Tuple>;
      active?: boolean;
    }
  ) => void;
  createMaterial: (opts: {
    name?: string;
    color?: string;
    roughness?: number;
    metalness?: number;
  }) => MaterialAsset;
  log: (level: 'info' | 'warn' | 'error', msg: string, source?: string) => void;
}

export function sanitizePluginSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `addon_${Date.now().toString(36)}`;
}

/**
 * Parses a real Godot 4 `plugin.cfg` INI file.
 */
export function parseGodotPluginCfg(cfgText: string): ParsedGodotPluginCfg {
  let inPluginSection = false;
  const map: Record<string, string> = {};

  for (const rawLine of cfgText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      const sec = line.slice(1, -1).trim().toLowerCase();
      inPluginSection = sec === 'plugin';
      continue;
    }
    if (!inPluginSection) continue;
    const eq = line.indexOf('=');
    if (eq > 0) {
      const key = line.slice(0, eq).trim().toLowerCase();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      map[key] = val;
    }
  }

  return {
    name: map.name || 'Plugin Sem Nome',
    description: map.description || '',
    author: map.author || 'Desenvolvedor',
    version: map.version || '1.0',
    script: map.script || 'plugin.gd',
  };
}

export function serializeGodotPluginCfg(opts: {
  name: string;
  description: string;
  author: string;
  version: string;
  scriptPath: string;
}): string {
  const esc = (s: string) => s.replace(/"/g, '\\"');
  return [
    '[plugin]',
    '',
    `name="${esc(opts.name)}"`,
    `description="${esc(opts.description)}"`,
    `author="${esc(opts.author)}"`,
    `version="${esc(opts.version)}"`,
    `script="${esc(opts.scriptPath)}"`,
    '',
  ].join('\n');
}

export function createGodotEditorPluginTemplate(opts: {
  name: string;
  language: EnginePluginLanguage;
}): string {
  if (opts.language === 'javascript') {
    return `// EditorPlugin JavaScript — ${opts.name}
// Executado nativamente pela Pixel Engine ao ativar em res://addons/

function _enter_tree() {
  print("Plugin ${opts.name} inicializado no editor.");
  add_tool_menu_item("${opts.name}: Gerar Pilar 3D", _on_spawn_prop);
  add_custom_type("Prop_${sanitizePluginSlug(opts.name)}", "MeshInstance3D");
}

function _on_spawn_prop() {
  const ei = get_editor_interface();
  const id = ei.spawn_object({
    name: "Pilar_${sanitizePluginSlug(opts.name)}",
    geometry: "cylinder",
    position: { x: 0, y: 1.5, z: 0 },
    scale: { x: 0.9, y: 3.0, z: 0.9 },
    color: "#d4d4d8"
  });
  print("Objeto criado pelo plugin: " + id);
}

function _exit_tree() {
  remove_tool_menu_item("${opts.name}: Gerar Pilar 3D");
  remove_custom_type("Prop_${sanitizePluginSlug(opts.name)}");
}
`;
  }

  return `@tool
extends EditorPlugin

const MENU_ACTION = "${opts.name}: Criar Bloco na Cena"

func _enter_tree():
\tprint("Plugin ${opts.name} ativo.")
\tadd_tool_menu_item(MENU_ACTION, Callable(self, "_on_create_block"))
\tadd_custom_type("${sanitizePluginSlug(opts.name)}_Node", "Node3D")

func _on_create_block():
\tvar ei = get_editor_interface()
\tvar obj_id = ei.spawn_object({ name: "${opts.name}_Mesh", geometry: "box", position: { x: 0, y: 1, z: 0 } })
\tprint("Bloco criado via EditorPlugin: " + str(obj_id))

func _exit_tree():
\tremove_tool_menu_item(MENU_ACTION)
\tremove_custom_type("${sanitizePluginSlug(opts.name)}_Node")
`;
}

export function createPluginAsset(opts: {
  name: string;
  slug?: string;
  description?: string;
  author?: string;
  version?: string;
  language?: EnginePluginLanguage;
  scriptPath?: string;
  enabled?: boolean;
  scriptCode?: string;
  cfgSource?: string;
  extraFiles?: EnginePluginFile[];
}): EnginePluginAsset {
  const language: EnginePluginLanguage = opts.language || 'gdscript';
  const slug = sanitizePluginSlug(opts.slug || opts.name);
  const scriptPath =
    opts.scriptPath || (language === 'javascript' ? 'plugin.js' : 'plugin.gd');
  const name = opts.name.trim() || 'Novo Plugin';
  const description = opts.description?.trim() || 'Plugin EditorPlugin compatível com Godot 4.';
  const author = opts.author?.trim() || 'Estúdio';
  const version = opts.version?.trim() || '1.0.0';

  const cfgSource =
    opts.cfgSource ||
    serializeGodotPluginCfg({
      name,
      description,
      author,
      version,
      scriptPath,
    });

  const scriptCode =
    opts.scriptCode ||
    createGodotEditorPluginTemplate({
      name,
      language,
    });

  return {
    id: `plg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    slug,
    name,
    description,
    author,
    version,
    scriptPath,
    language,
    enabled: opts.enabled ?? true,
    cfgSource,
    scriptCode,
    extraFiles: opts.extraFiles,
    installedAt: new Date().toISOString(),
  };
}

function normalizeZipPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Imports one or more real Godot 4 plugins from a .zip addon archive
 * (looking for `addons/<slug>/plugin.cfg` or root `plugin.cfg`).
 */
export async function importGodotPluginsFromZip(
  file: File
): Promise<EnginePluginAsset[]> {
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const allEntries = Object.keys(zip.files).filter((k) => !zip.files[k].dir);

  const cfgPaths = allEntries.filter((p) =>
    normalizeZipPath(p).toLowerCase().endsWith('plugin.cfg')
  );

  if (cfgPaths.length === 0) {
    // Fallback: check if zip contains standalone .js or .gd plugin script
    const scriptEntry = allEntries.find((p) => /\.(gd|js|mjs)$/i.test(p));
    if (!scriptEntry) {
      throw new Error(
        'Nenhum arquivo plugin.cfg ou script EditorPlugin (.gd / .js) encontrado no ZIP.'
      );
    }
    const content = await zip.files[scriptEntry].async('string');
    const baseName = file.name.replace(/\.zip$/i, '');
    const lang: EnginePluginLanguage = scriptEntry.toLowerCase().endsWith('.js')
      ? 'javascript'
      : 'gdscript';
    return [
      createPluginAsset({
        name: baseName,
        language: lang,
        scriptPath: scriptEntry.split('/').pop() || (lang === 'javascript' ? 'plugin.js' : 'plugin.gd'),
        scriptCode: content,
        enabled: true,
      }),
    ];
  }

  const results: EnginePluginAsset[] = [];

  for (const cfgKey of cfgPaths) {
    const cfgText = await zip.files[cfgKey].async('string');
    const parsed = parseGodotPluginCfg(cfgText);
    const normCfg = normalizeZipPath(cfgKey);
    const dirPrefix = normCfg.includes('/')
      ? normCfg.slice(0, normCfg.lastIndexOf('/') + 1)
      : '';

    const parts = dirPrefix.replace(/\/$/, '').split('/').filter(Boolean);
    const slug = sanitizePluginSlug(
      parts[parts.length - 1] || parsed.name || file.name.replace(/\.zip$/i, '')
    );

    const targetScriptRel = normalizeZipPath(parsed.script).replace(/^res:\/\//, '');
    const resolvedCandidates = [
      `${dirPrefix}${targetScriptRel}`,
      targetScriptRel,
      `${dirPrefix}plugin.gd`,
      `${dirPrefix}plugin.js`,
    ];

    let matchedScriptKey: string | undefined;
    for (const cand of resolvedCandidates) {
      const found = allEntries.find(
        (e) => normalizeZipPath(e).toLowerCase() === cand.toLowerCase()
      );
      if (found) {
        matchedScriptKey = found;
        break;
      }
    }

    const scriptCode = matchedScriptKey
      ? await zip.files[matchedScriptKey].async('string')
      : createGodotEditorPluginTemplate({
          name: parsed.name,
          language: parsed.script.endsWith('.js') ? 'javascript' : 'gdscript',
        });

    const language: EnginePluginLanguage =
      (matchedScriptKey || parsed.script).toLowerCase().endsWith('.js')
        ? 'javascript'
        : 'gdscript';

    const extraFiles: EnginePluginFile[] = [];
    for (const entryKey of allEntries) {
      const norm = normalizeZipPath(entryKey);
      if (norm === normCfg || entryKey === matchedScriptKey) continue;
      if (dirPrefix && !norm.startsWith(dirPrefix)) continue;
      if (/\.(gd|js|ts|cs|txt|md|json|cfg|tscn|tres|gdshader)$/i.test(norm)) {
        const text = await zip.files[entryKey].async('string');
        extraFiles.push({
          path: dirPrefix ? norm.slice(dirPrefix.length) : norm,
          content: text,
        });
      }
    }

    results.push(
      createPluginAsset({
        name: parsed.name,
        slug,
        description: parsed.description,
        author: parsed.author,
        version: parsed.version,
        language,
        scriptPath: parsed.script,
        cfgSource: cfgText,
        scriptCode,
        extraFiles: extraFiles.length > 0 ? extraFiles : undefined,
        enabled: true,
      })
    );
  }

  return results;
}

/**
 * Imports plugins from selected files / folder (`plugin.cfg` + script, or standalone `.gd`/`.js`).
 */
export async function importGodotPluginsFromFiles(
  files: FileList
): Promise<EnginePluginAsset[]> {
  const fileArray = Array.from(files);
  const zipFiles = fileArray.filter((f) => f.name.toLowerCase().endsWith('.zip'));
  const imported: EnginePluginAsset[] = [];

  for (const zf of zipFiles) {
    const zPlugins = await importGodotPluginsFromZip(zf);
    imported.push(...zPlugins);
  }

  const nonZip = fileArray.filter((f) => !f.name.toLowerCase().endsWith('.zip'));
  if (nonZip.length > 0) {
    const cfgFiles = nonZip.filter((f) => f.name.toLowerCase() === 'plugin.cfg');
    if (cfgFiles.length > 0) {
      for (const cfgFile of cfgFiles) {
        const cfgText = await cfgFile.text();
        const parsed = parseGodotPluginCfg(cfgText);
        const rel = normalizeZipPath(
          (cfgFile as File & { webkitRelativePath?: string }).webkitRelativePath ||
            cfgFile.name
        );
        const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : '';
        const slug = sanitizePluginSlug(
          dir.split('/').filter(Boolean).pop() || parsed.name
        );

        const scriptFile =
          nonZip.find((f) => {
            const r = normalizeZipPath(
              (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
            );
            return (
              r.toLowerCase() === `${dir}${parsed.script}`.toLowerCase() ||
              f.name.toLowerCase() === parsed.script.toLowerCase()
            );
          }) ||
          nonZip.find((f) => /\.(gd|js)$/i.test(f.name));

        const scriptCode = scriptFile
          ? await scriptFile.text()
          : createGodotEditorPluginTemplate({
              name: parsed.name,
              language: parsed.script.endsWith('.js') ? 'javascript' : 'gdscript',
            });
        const language: EnginePluginLanguage =
          (scriptFile?.name || parsed.script).toLowerCase().endsWith('.js')
            ? 'javascript'
            : 'gdscript';

        imported.push(
          createPluginAsset({
            name: parsed.name,
            slug,
            description: parsed.description,
            author: parsed.author,
            version: parsed.version,
            language,
            scriptPath: parsed.script,
            cfgSource: cfgText,
            scriptCode,
            enabled: true,
          })
        );
      }
    } else {
      for (const f of nonZip) {
        if (!/\.(gd|js|mjs)$/i.test(f.name)) continue;
        const text = await f.text();
        const lang: EnginePluginLanguage = f.name.toLowerCase().endsWith('.js')
          ? 'javascript'
          : 'gdscript';
        const cleanName = f.name.replace(/\.(gd|js|mjs)$/i, '');
        imported.push(
          createPluginAsset({
            name: cleanName,
            language: lang,
            scriptPath: f.name,
            scriptCode: text,
            enabled: true,
          })
        );
      }
    }
  }

  if (imported.length === 0) {
    throw new Error(
      'Selecione um arquivo .zip de addon Godot 4, uma pasta com plugin.cfg, ou um script .gd/.js.'
    );
  }

  return imported;
}

/**
 * Exports a Pixel Engine plugin back into an authentic Godot 4 `addons/<slug>/` ZIP package.
 */
export async function downloadPluginAsGodotZip(
  plugin: EnginePluginAsset
): Promise<void> {
  const zip = new JSZip();
  const root = `addons/${plugin.slug}`;
  zip.file(`${root}/plugin.cfg`, plugin.cfgSource);
  zip.file(`${root}/${plugin.scriptPath}`, plugin.scriptCode);
  for (const extra of plugin.extraFiles || []) {
    zip.file(`${root}/${extra.path}`, extra.content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${plugin.slug}_godot4_addon.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Transpiles Godot 4 GDScript EditorPlugin syntax into executable JavaScript.
 */
export function transpileGdEditorPluginToJs(gdCode: string): string {
  const lines = gdCode.split(/\r?\n/);
  const out: string[] = [];
  const indentStack: number[] = [0];

  const getIndent = (line: string) => {
    let count = 0;
    for (const ch of line) {
      if (ch === '\t') count += 2;
      else if (ch === ' ') count += 1;
      else break;
    }
    return count;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    if (trimmed.startsWith('#')) {
      out.push(`// ${trimmed.slice(1)}`);
      continue;
    }
    if (
      trimmed.startsWith('@tool') ||
      trimmed.startsWith('tool') ||
      trimmed.startsWith('extends ') ||
      trimmed.startsWith('class_name ')
    ) {
      continue;
    }

    const indent = getIndent(rawLine);
    while (indentStack.length > 1 && indent < indentStack[indentStack.length - 1]) {
      indentStack.pop();
      out.push('}'.padStart(indentStack[indentStack.length - 1] + 1, ' '));
    }

    let stmt = trimmed;
    // Transform GDScript constructs to JS
    stmt = stmt
      .replace(/Callable\s*\(\s*self\s*,\s*["']([^"']+)["']\s*\)/g, '$1')
      .replace(/\bself\./g, '')
      .replace(/\btrue\b/g, 'true')
      .replace(/\bfalse\b/g, 'false')
      .replace(/\bnull\b/g, 'null')
      .replace(/\bstr\s*\(/g, 'String(')
      .replace(/\band\b/g, '&&')
      .replace(/\bor\b/g, '||')
      .replace(/\bnot\s+/g, '!');

    if (stmt.startsWith('const ')) {
      out.push(stmt.endsWith(';') ? stmt : `${stmt};`);
      continue;
    }

    if (stmt.startsWith('var ')) {
      // Remove optional GDScript type hints like `var x: float = 1.0`
      const cleaned = stmt.replace(/^var\s+([a-zA-Z0-9_]+)\s*:\s*[a-zA-Z0-9_<>[\]]+/, 'let $1').replace(/^var\s+/, 'let ');
      out.push(cleaned.endsWith(';') ? cleaned : `${cleaned};`);
      continue;
    }

    const funcMatch = stmt.match(/^func\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s*(?:->\s*[^:]+)?:\s*$/);
    if (funcMatch) {
      const fnName = funcMatch[1];
      const params = funcMatch[2]
        .split(',')
        .map((p) => p.trim().split(':')[0].split('=')[0].trim())
        .filter(Boolean)
        .join(', ');
      out.push(`function ${fnName}(${params}) {`);
      indentStack.push(indent + 2);
      continue;
    }

    const ifMatch = stmt.match(/^if\s+(.+):\s*$/);
    if (ifMatch) {
      out.push(`if (${ifMatch[1]}) {`);
      indentStack.push(indent + 2);
      continue;
    }

    const elifMatch = stmt.match(/^elif\s+(.+):\s*$/);
    if (elifMatch) {
      out.push(`} else if (${elifMatch[1]}) {`);
      continue;
    }

    if (/^else\s*:\s*$/.test(stmt)) {
      out.push('} else {');
      continue;
    }

    const forRangeMatch = stmt.match(/^for\s+([a-zA-Z0-9_]+)\s+in\s+range\(([^)]+)\)\s*:\s*$/);
    if (forRangeMatch) {
      const [, iter, arg] = forRangeMatch;
      out.push(`for (let ${iter} = 0; ${iter} < (${arg}); ${iter}++) {`);
      indentStack.push(indent + 2);
      continue;
    }

    if (stmt === 'pass') {
      continue;
    }

    out.push(stmt.endsWith(';') ? stmt : `${stmt};`);
  }

  while (indentStack.length > 1) {
    indentStack.pop();
    out.push('}');
  }

  return out.join('\n');
}

/**
 * Executes all enabled plugins' `_enter_tree()` lifecycles inside a scoped EditorPlugin sandbox,
 * returning registered tools, custom types, autoloads, and teardown hooks.
 */
export function runEnabledPlugins(
  plugins: EnginePluginAsset[],
  bridge: EditorPluginHostBridge
): PluginRuntimeRegistry {
  const registry: PluginRuntimeRegistry = {
    tools: [],
    customTypes: [],
    autoloads: [],
    teardowns: [],
  };

  for (const plugin of plugins) {
    if (!plugin.enabled) continue;

    try {
      const jsBody =
        plugin.language === 'gdscript'
          ? transpileGdEditorPluginToJs(plugin.scriptCode)
          : plugin.scriptCode;

      const editorInterface = {
        get_edited_scene_root: () => bridge.getSceneObjects(),
        get_selection: () => bridge.getSelectedObject(),
        spawn_object: (opts: Parameters<EditorPluginHostBridge['spawnObject']>[0]) =>
          bridge.spawnObject(opts || {}),
        update_object: (
          id: string,
          patch: Parameters<EditorPluginHostBridge['updateObject']>[1]
        ) => bridge.updateObject(id, patch),
        create_material: (
          opts: Parameters<EditorPluginHostBridge['createMaterial']>[0]
        ) => bridge.createMaterial(opts || {}),
        log: (msg: string) => bridge.log('info', String(msg), `Plugin:${plugin.name}`),
      };

      const pluginApi = {
        print: (...args: unknown[]) =>
          bridge.log(
            'info',
            args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '),
            `Plugin:${plugin.name}`
          ),
        push_warning: (msg: string) =>
          bridge.log('warn', String(msg), `Plugin:${plugin.name}`),
        push_error: (msg: string) =>
          bridge.log('error', String(msg), `Plugin:${plugin.name}`),
        get_editor_interface: () => editorInterface,
        add_tool_menu_item: (label: string, callback: () => void) => {
          registry.tools.push({
            id: `${plugin.id}__${label}`,
            pluginId: plugin.id,
            pluginName: plugin.name,
            label: String(label),
            run: () => {
              try {
                if (typeof callback === 'function') callback();
              } catch (err) {
                bridge.log(
                  'error',
                  `Erro ao executar ferramenta "${label}" de ${plugin.name}: ${
                    err instanceof Error ? err.message : String(err)
                  }`,
                  'Plugins'
                );
              }
            },
          });
        },
        remove_tool_menu_item: (label: string) => {
          registry.tools = registry.tools.filter(
            (t) => !(t.pluginId === plugin.id && t.label === String(label))
          );
        },
        add_custom_type: (name: string, baseType = 'Node3D') => {
          const lower = String(baseType).toLowerCase();
          const geometry: GeometryKind = lower.includes('sphere')
            ? 'sphere'
            : lower.includes('capsule')
            ? 'capsule'
            : 'box';
          registry.customTypes.push({
            pluginId: plugin.id,
            name: String(name),
            baseType: String(baseType),
            geometry,
          });
        },
        remove_custom_type: (name: string) => {
          registry.customTypes = registry.customTypes.filter(
            (ct) => !(ct.pluginId === plugin.id && ct.name === String(name))
          );
        },
        add_autoload_singleton: (name: string, path: string) => {
          registry.autoloads.push({
            pluginId: plugin.id,
            name: String(name),
            path: String(path),
          });
        },
        remove_autoload_singleton: (name: string) => {
          registry.autoloads = registry.autoloads.filter(
            (al) => !(al.pluginId === plugin.id && al.name === String(name))
          );
        },
      };

      const wrappedCode = `
        "use strict";
        const {
          print,
          push_warning,
          push_error,
          get_editor_interface,
          add_tool_menu_item,
          remove_tool_menu_item,
          add_custom_type,
          remove_custom_type,
          add_autoload_singleton,
          remove_autoload_singleton
        } = api;
        ${jsBody}
        if (typeof _enter_tree === 'function') {
          _enter_tree();
        }
        return {
          exit: typeof _exit_tree === 'function' ? _exit_tree : null
        };
      `;

      const factory = new Function('api', wrappedCode);
      const hooks = factory(pluginApi) as { exit?: (() => void) | null } | undefined;
      if (hooks?.exit) {
        registry.teardowns.push(() => {
          try {
            hooks.exit?.();
          } catch {
            // ignore teardown error
          }
        });
      }
    } catch (err) {
      bridge.log(
        'error',
        `Falha ao carregar plugin "${plugin.name}" (${plugin.scriptPath}): ${
          err instanceof Error ? err.message : String(err)
        }`,
        'Plugins'
      );
    }
  }

  return registry;
}
