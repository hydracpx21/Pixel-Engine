import { ScriptAsset, Vec3Tuple } from '../types/engine';

export interface ScriptRuntimeInstance {
  onStart?: (self: ScriptGameObjectProxy) => void;
  onUpdate?: (self: ScriptGameObjectProxy, dt: number) => void;
  onCollision?: (self: ScriptGameObjectProxy, other: ScriptGameObjectProxy) => void;
  onTriggerEnter?: (self: ScriptGameObjectProxy, other: ScriptGameObjectProxy) => void;
}

export interface ScriptGameObjectProxy {
  id: string;
  name: string;
  tag: string;
  active: boolean;
  transform: {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
    Translate: (dx: number, dy: number, dz: number) => void;
    Rotate: (dx: number, dy: number, dz: number) => void;
  };
  rigidbody: {
    velocity: { x: number; y: number; z: number };
    AddForce: (fx: number, fy: number, fz: number) => void;
  };
  skeleton?: {
    Play: (clipName: string) => void;
    Stop: () => void;
  };
}

export interface ScriptRaycastHit {
  entityId: string;
  name: string;
  tag: string;
  distance: number;
  point: Vec3Tuple;
  normal: Vec3Tuple;
}

export interface ScriptEngineAPI {
  input: {
    GetKey: (code: string) => boolean;
    GetKeyDown: (code: string) => boolean;
    GetAxis: (axis: string) => number;
  };
  debug: {
    log: (msg: unknown) => void;
    warn: (msg: unknown) => void;
    error: (msg: unknown) => void;
  };
  physics?: {
    Raycast: (
      ox: number,
      oy: number,
      oz: number,
      dx: number,
      dy: number,
      dz: number,
      maxDist?: number
    ) => ScriptRaycastHit | null;
  };
  time: {
    deltaTime: number;
    elapsed: number;
  };
  findByName: (name: string) => ScriptGameObjectProxy | null;
}

/**
 * Transpiles C# PixelBehaviour scripts into executable JavaScript functions.
 * Supports C# fields, Start(), Update(float dt), OnCollisionEnter, OnTriggerEnter,
 * Input.*, Physics.Raycast, Debug.Log, Mathf.*, transform.*, rigidbody.*, skeleton.*.
 */
export function transpileCSharpToJS(csharpCode: string): string {
  let code = csharpCode;

  code = code.replace(/^\s*using\s+[^;]+;\s*$/gm, '');
  code = code.replace(/^\s*namespace\s+[\w.]+\s*\{/gm, '');

  const classMatch = code.match(
    /(?:public\s+|private\s+|internal\s+)?class\s+(\w+)(?:\s*:\s*[\w,\s]+)?\s*\{/
  );
  if (classMatch && classMatch.index !== undefined) {
    const startIdx = classMatch.index + classMatch[0].length;
    const lastBrace = code.lastIndexOf('}');
    if (lastBrace > startIdx) {
      code = code.slice(startIdx, lastBrace);
    }
  }

  code = code.replace(/\b(-?\d+(?:\.\d+)?)f\b/gi, '$1');

  code = code.replace(
    /\b(?:public|private|protected|readonly|static)\s+(?:float|double|int|bool|boolean|string|var|Vector3)\s+(\w+)\s*=/g,
    'let $1 ='
  );
  code = code.replace(
    /\b(?:public|private|protected)\s+(?:float|double|int|bool|boolean|string|Vector3)\s+(\w+)\s*;/g,
    'let $1 = 0;'
  );

  code = code.replace(
    /\b(?:float|double|int|bool|boolean|string|Vector3)\s+(\w+)\s*=/g,
    'let $1 ='
  );

  code = code.replace(
    /\b(?:public\s+|private\s+|protected\s+)?void\s+Start\s*\(\s*\)/g,
    'function onStart(self)'
  );
  code = code.replace(
    /\b(?:public\s+|private\s+|protected\s+)?void\s+Update\s*\(\s*(?:float|double)?\s*(\w*)\s*\)/g,
    (_m, dtName) => `function onUpdate(self, ${dtName || 'dt'})`
  );
  code = code.replace(
    /\b(?:public\s+|private\s+|protected\s+)?void\s+OnCollisionEnter\s*\(\s*(?:GameObject|Collision)?\s*(\w+)\s*\)/g,
    (_m, argName) => `function onCollision(self, ${argName || 'other'})`
  );
  code = code.replace(
    /\b(?:public\s+|private\s+|protected\s+)?void\s+OnTriggerEnter\s*\(\s*(?:GameObject|Collider)?\s*(\w+)\s*\)/g,
    (_m, argName) => `function onTriggerEnter(self, ${argName || 'other'})`
  );
  code = code.replace(
    /\b(?:public\s+|private\s+|protected\s+)?(?:void|float|int|bool|string)\s+(\w+)\s*\(([^)]*)\)/g,
    (_m, fnName, args) => {
      const cleanArgs = args
        .replace(/\b(?:float|double|int|bool|boolean|string|GameObject|Vector3)\s+/g, '')
        .trim();
      return `function ${fnName}(${cleanArgs})`;
    }
  );

  code = code.replace(/\bDebug\.Log\s*\(/g, 'debug.log(');
  code = code.replace(/\bDebug\.LogWarning\s*\(/g, 'debug.warn(');
  code = code.replace(/\bDebug\.LogError\s*\(/g, 'debug.error(');
  code = code.replace(/\bInput\./g, 'input.');
  code = code.replace(/\bPhysics\.Raycast\s*\(/g, 'physics.Raycast(');
  code = code.replace(/\bTime\.deltaTime\b/g, 'time.deltaTime');
  code = code.replace(/\bTime\.time\b/g, 'time.elapsed');
  code = code.replace(/\bMathf\.Sin\b/g, 'Math.sin');
  code = code.replace(/\bMathf\.Cos\b/g, 'Math.cos');
  code = code.replace(/\bMathf\.Abs\b/g, 'Math.abs');
  code = code.replace(/\bMathf\.Clamp\b/g, '((v,a,b)=>Math.max(a,Math.min(b,v)))');
  code = code.replace(/\bMathf\.Lerp\b/g, '((a,b,t)=>a+(b-a)*t)');
  code = code.replace(/\bMathf\.PI\b/g, 'Math.PI');
  code = code.replace(/\bgameObject\b/g, 'self');
  code = code.replace(/\b(?<!self\.)transform\b/g, 'self.transform');
  code = code.replace(/\b(?<!self\.)rigidbody\b/g, 'self.rigidbody');
  code = code.replace(/\b(?<!self\.)skeleton\b/g, 'self.skeleton');

  return code;
}

/**
 * Transpiles Godot 4 GDScript (.gd) into executable JavaScript functions.
 * Supports extends, class_name, # comments, @export var, var/const with optional types,
 * func _ready(), _process(delta), _physics_process(delta), _on_body_entered(body),
 * indentation-scoped if/elif/else/for/while blocks, print(), Vector2/Vector3,
 * position/rotation_degrees/scale, translate(), rotate_x/y/z(), and Input.* helpers.
 */
export function transpileGDScriptToJS(gdCode: string): string {
  const rawLines = gdCode.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [
    'const Vector3 = (x=0,y=0,z=0) => ({x,y,z});',
    'const Vector2 = (x=0,y=0) => ({x,y,z:0});',
    'const PI = Math.PI;',
    'const TAU = Math.PI * 2;',
    'const sin = Math.sin, cos = Math.cos, abs = Math.abs, clamp = (v,a,b)=>Math.max(a,Math.min(b,v)), lerp = (a,b,t)=>a+(b-a)*t, deg_to_rad = (d)=>d*Math.PI/180, rad_to_deg = (r)=>r*180/Math.PI;',
    'const print = (...a) => debug.log(a.map(v => typeof v === "object" && v !== null ? JSON.stringify(v) : String(v)).join(" "));',
    'const push_warning = (...a) => debug.warn(a.join(" "));',
    'const push_error = (...a) => debug.error(a.join(" "));',
    'const _gdInput = {',
    '  get_axis: (neg, pos) => {',
    '    const n = String(neg).toLowerCase(), p = String(pos).toLowerCase();',
    '    if (n.includes("left") || p.includes("right")) return input.GetAxis("Horizontal");',
    '    if (n.includes("up") || n.includes("forward") || p.includes("down") || p.includes("back")) return input.GetAxis("Vertical");',
    '    return (input.GetKey(pos) ? 1 : 0) - (input.GetKey(neg) ? 1 : 0);',
    '  },',
    '  is_action_pressed: (act) => {',
    '    const a = String(act).toLowerCase();',
    '    if (a.includes("jump") || a.includes("accept")) return input.GetKey("Space");',
    '    if (a.includes("left")) return input.GetKey("KeyA") || input.GetKey("ArrowLeft");',
    '    if (a.includes("right")) return input.GetKey("KeyD") || input.GetKey("ArrowRight");',
    '    if (a.includes("up") || a.includes("forward")) return input.GetKey("KeyW") || input.GetKey("ArrowUp");',
    '    if (a.includes("down") || a.includes("back")) return input.GetKey("KeyS") || input.GetKey("ArrowDown");',
    '    return input.GetKey(act);',
    '  },',
    '  is_action_just_pressed: (act) => {',
    '    const a = String(act).toLowerCase();',
    '    if (a.includes("jump") || a.includes("accept")) return input.GetKeyDown("Space");',
    '    return input.GetKeyDown(act);',
    '  },',
    '  is_key_pressed: (k) => input.GetKey(String(k)),',
    '};',
  ];

  const indentStack: number[] = [0];
  let inFunc = false;
  let hasProcess = false;
  let hasPhysics = false;

  const rewriteExpr = (expr: string, insideFunc: boolean): string => {
    let e = expr;
    // Strip inline # comment (naive outside quotes)
    let inStr: string | null = null;
    for (let i = 0; i < e.length; i++) {
      const ch = e[i];
      if (inStr) {
        if (ch === inStr && e[i - 1] !== '\\') inStr = null;
      } else if (ch === '"' || ch === "'") {
        inStr = ch;
      } else if (ch === '#') {
        e = e.slice(0, i).trimEnd();
        break;
      }
    }
    e = e.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false');
    e = e.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\s+/g, '!');
    e = e.replace(/\bInput\./g, '_gdInput.');
    e = e.replace(/\bVector3\.(ZERO|ONE|UP|DOWN|LEFT|RIGHT|FORWARD|BACK)\b/g, (_m, k) => {
      const map: Record<string, string> = {
        ZERO: 'Vector3(0,0,0)',
        ONE: 'Vector3(1,1,1)',
        UP: 'Vector3(0,1,0)',
        DOWN: 'Vector3(0,-1,0)',
        LEFT: 'Vector3(-1,0,0)',
        RIGHT: 'Vector3(1,0,0)',
        FORWARD: 'Vector3(0,0,-1)',
        BACK: 'Vector3(0,0,1)',
      };
      return map[k] || 'Vector3(0,0,0)';
    });
    if (insideFunc) {
      e = e.replace(/\b(?<!\.)translate\s*\(\s*Vector3\s*\(([^)]+)\)\s*\)/g, 'self.transform.Translate($1)');
      e = e.replace(/\b(?<!\.)translate\s*\(([^)]+)\)/g, '((v)=>v&&typeof v==="object"?self.transform.Translate(v.x||0,v.y||0,v.z||0):null)($1)');
      e = e.replace(/\b(?<!\.)rotate_x\s*\(([^)]+)\)/g, 'self.transform.Rotate(rad_to_deg($1), 0, 0)');
      e = e.replace(/\b(?<!\.)rotate_y\s*\(([^)]+)\)/g, 'self.transform.Rotate(0, rad_to_deg($1), 0)');
      e = e.replace(/\b(?<!\.)rotate_z\s*\(([^)]+)\)/g, 'self.transform.Rotate(0, 0, rad_to_deg($1))');
      e = e.replace(/\b(?<!\.)position\b/g, 'self.transform.position');
      e = e.replace(/\b(?<!\.)rotation_degrees\b/g, 'self.transform.rotation');
      e = e.replace(/\b(?<!\.)global_position\b/g, 'self.transform.position');
      e = e.replace(/\b(?<!\.)scale\b/g, 'self.transform.scale');
      e = e.replace(/\b(?<!\.)velocity\b/g, 'self.rigidbody.velocity');
      e = e.replace(/\b(?<!\.)visible\b/g, 'self.active');
      e = e.replace(/\b(?<!\.)move_and_slide\s*\(\s*\)/g, '/* handled by physics stepper */');
    }
    return e.trim();
  };

  const closeIndentsTo = (target: number) => {
    while (indentStack.length > 1 && indentStack[indentStack.length - 1] > target) {
      indentStack.pop();
      out.push('}');
      if (indentStack.length === 1) inFunc = false;
    }
  };

  for (const raw of rawLines) {
    const expanded = raw.replace(/\t/g, '    ');
    const trimmed = expanded.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^(?:extends|class_name|@tool|@icon|signal)\b/.test(trimmed)) continue;
    if (trimmed === 'pass') continue;

    const indent = expanded.length - expanded.trimStart().length;
    closeIndentsTo(indent);

    // Strip leading @export / @onready annotations
    const cleaned = trimmed.replace(/^@(?:export(?:_\w+)?(?:\([^)]*\))?|onready)\s+/, '');

    // Function declaration
    const fnMatch = cleaned.match(/^func\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*[\w.]+)?\s*:\s*$/);
    if (fnMatch) {
      const fnName = fnMatch[1];
      const rawArgs = fnMatch[2]
        .split(',')
        .map((a) => a.trim().split(':')[0].trim())
        .filter(Boolean);
      inFunc = true;
      if (fnName === '_ready') {
        out.push('function onStart(self) {');
      } else if (fnName === '_process') {
        hasProcess = true;
        out.push(`function _gd_process(self, ${rawArgs[0] || 'delta'}) {`);
      } else if (fnName === '_physics_process') {
        hasPhysics = true;
        out.push(`function _gd_physics(self, ${rawArgs[0] || 'delta'}) {`);
      } else if (fnName === '_on_body_entered') {
        out.push(`function onCollision(self, ${rawArgs[0] || 'body'}) {`);
      } else if (fnName === '_on_area_entered') {
        out.push(`function onTriggerEnter(self, ${rawArgs[0] || 'area'}) {`);
      } else {
        out.push(`function ${fnName}(${rawArgs.join(', ')}) {`);
      }
      indentStack.push(indent + 1);
      continue;
    }

    // var / const declaration
    const varMatch = cleaned.match(/^(var|const)\s+(\w+)(?:\s*:\s*[\w.\[\]]+)?(?:\s*(:?=)\s*(.+))?$/);
    if (varMatch) {
      const kw = varMatch[1] === 'const' ? 'const' : 'let';
      const vName = varMatch[2];
      const rhs = varMatch[4] ? rewriteExpr(varMatch[4], inFunc) : 'null';
      out.push(`${kw} ${vName} = ${rhs};`);
      continue;
    }

    // Control flow
    const ifMatch = cleaned.match(/^if\s+(.+):$/);
    if (ifMatch) {
      out.push(`if (${rewriteExpr(ifMatch[1], inFunc)}) {`);
      indentStack.push(indent + 1);
      continue;
    }
    const elifMatch = cleaned.match(/^elif\s+(.+):$/);
    if (elifMatch) {
      out.push(`else if (${rewriteExpr(elifMatch[1], inFunc)}) {`);
      indentStack.push(indent + 1);
      continue;
    }
    if (/^else\s*:$/.test(cleaned)) {
      out.push('else {');
      indentStack.push(indent + 1);
      continue;
    }
    const whileMatch = cleaned.match(/^while\s+(.+):$/);
    if (whileMatch) {
      out.push(`while (${rewriteExpr(whileMatch[1], inFunc)}) {`);
      indentStack.push(indent + 1);
      continue;
    }
    const forRangeMatch = cleaned.match(/^for\s+(\w+)\s+in\s+range\s*\(([^)]+)\)\s*:$/);
    if (forRangeMatch) {
      const parts = forRangeMatch[2].split(',').map((s) => rewriteExpr(s, inFunc));
      const v = forRangeMatch[1];
      if (parts.length === 1) {
        out.push(`for (let ${v} = 0; ${v} < (${parts[0]}); ${v}++) {`);
      } else {
        const step = parts[2] || '1';
        out.push(`for (let ${v} = (${parts[0]}); ${v} < (${parts[1]}); ${v} += (${step})) {`);
      }
      indentStack.push(indent + 1);
      continue;
    }
    const forInMatch = cleaned.match(/^for\s+(\w+)\s+in\s+(.+):$/);
    if (forInMatch) {
      out.push(`for (const ${forInMatch[1]} of (${rewriteExpr(forInMatch[2], inFunc)})) {`);
      indentStack.push(indent + 1);
      continue;
    }

    const stmt = rewriteExpr(cleaned, inFunc);
    if (stmt) out.push(`${stmt};`);
  }

  closeIndentsTo(0);

  if (hasProcess || hasPhysics) {
    out.push('function onUpdate(self, dt) {');
    if (hasPhysics) out.push('  _gd_physics(self, dt);');
    if (hasProcess) out.push('  _gd_process(self, dt);');
    out.push('}');
  }

  return out.join('\n');
}

export function compileScriptAsset(
  script: ScriptAsset,
  api: ScriptEngineAPI
): { instance: ScriptRuntimeInstance | null; error: string | null } {
  try {
    const jsCode =
      script.language === 'gdscript'
        ? transpileGDScriptToJS(script.code)
        : script.language === 'csharp'
        ? transpileCSharpToJS(script.code)
        : script.code;

    const wrapped = `
      "use strict";
      ${jsCode}
      return {
        onStart: typeof onStart === 'function' ? onStart : (typeof Start === 'function' ? Start : undefined),
        onUpdate: typeof onUpdate === 'function' ? onUpdate : (typeof Update === 'function' ? Update : undefined),
        onCollision: typeof onCollision === 'function' ? onCollision : (typeof OnCollisionEnter === 'function' ? OnCollisionEnter : undefined),
        onTriggerEnter: typeof onTriggerEnter === 'function' ? onTriggerEnter : (typeof OnTriggerEnter === 'function' ? OnTriggerEnter : undefined)
      };
    `;

    const physicsFallback = api.physics || { Raycast: () => null };
    const factory = new Function(
      'input',
      'debug',
      'time',
      'findByName',
      'physics',
      wrapped
    );
    const instance = factory(
      api.input,
      api.debug,
      api.time,
      api.findByName,
      physicsFallback
    ) as ScriptRuntimeInstance;

    return { instance, error: null };
  } catch (err) {
    return {
      instance: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
