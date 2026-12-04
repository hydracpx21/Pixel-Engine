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

export function compileScriptAsset(
  script: ScriptAsset,
  api: ScriptEngineAPI
): { instance: ScriptRuntimeInstance | null; error: string | null } {
  try {
    const jsCode =
      script.language === 'csharp' ? transpileCSharpToJS(script.code) : script.code;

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
