import {
  BlueprintAsset,
  BlueprintConnection,
  BlueprintNode,
  BlueprintNodeType,
  BlueprintPinKind,
} from '../types/engine';
import {
  ScriptEngineAPI,
  ScriptGameObjectProxy,
  ScriptRuntimeInstance,
} from './csharpTranspiler';

export type BlueprintCategory = 'Eventos' | 'Fluxo' | 'Ações & Física' | 'Input & Mundo' | 'Matemática';

export interface BlueprintPinSpec {
  id: string;
  label: string;
  kind: BlueprintPinKind;
  defaultValue?: string | number | boolean;
  enumOptions?: { value: string; label: string }[];
  hideInlineWhenUnwired?: boolean;
}

export interface BlueprintNodeSpec {
  type: BlueprintNodeType;
  title: string;
  subtitle: string;
  category: BlueprintCategory;
  headerColor: string; // hex
  inputs: BlueprintPinSpec[];
  outputs: BlueprintPinSpec[];
  width?: number;
}

export const BLUEPRINT_PIN_COLORS: Record<BlueprintPinKind, string> = {
  exec: '#ffffff',
  float: '#4ade80',
  bool: '#f87171',
  string: '#e879f9',
  vec3: '#38bdf8',
};

export const BLUEPRINT_NODE_CATALOG: Record<BlueprintNodeType, BlueprintNodeSpec> = {
  EventBeginPlay: {
    type: 'EventBeginPlay',
    title: 'Event BeginPlay',
    subtitle: 'Executa ao iniciar o jogo',
    category: 'Eventos',
    headerColor: '#7f1d1d',
    inputs: [],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 200,
  },
  EventTick: {
    type: 'EventTick',
    title: 'Event Tick',
    subtitle: 'Executa a cada frame',
    category: 'Eventos',
    headerColor: '#7f1d1d',
    inputs: [],
    outputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'delta', label: 'Delta Seconds', kind: 'float' },
    ],
    width: 210,
  },
  EventOnKey: {
    type: 'EventOnKey',
    title: 'Event OnKeyDown',
    subtitle: 'Dispara ao pressionar tecla',
    category: 'Eventos',
    headerColor: '#7f1d1d',
    inputs: [
      {
        id: 'key',
        label: 'Tecla',
        kind: 'string',
        defaultValue: 'Space',
        enumOptions: [
          { value: 'Space', label: 'Space (Pular)' },
          { value: 'KeyW', label: 'W' },
          { value: 'KeyA', label: 'A' },
          { value: 'KeyS', label: 'S' },
          { value: 'KeyD', label: 'D' },
          { value: 'KeyE', label: 'E (Interagir)' },
          { value: 'ShiftLeft', label: 'Shift' },
        ],
      },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 215,
  },
  EventOnCollision: {
    type: 'EventOnCollision',
    title: 'Event Hit / Collision',
    subtitle: 'Colisão ou Trigger',
    category: 'Eventos',
    headerColor: '#7f1d1d',
    inputs: [],
    outputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'otherName', label: 'Other Actor', kind: 'string' },
    ],
    width: 215,
  },
  Branch: {
    type: 'Branch',
    title: 'Branch (If / Else)',
    subtitle: 'Desvio condicional',
    category: 'Fluxo',
    headerColor: '#334155',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'condition', label: 'Condition', kind: 'bool', defaultValue: true },
    ],
    outputs: [
      { id: 'true', label: 'True', kind: 'exec' },
      { id: 'false', label: 'False', kind: 'exec' },
    ],
    width: 205,
  },
  AddActorLocalOffset: {
    type: 'AddActorLocalOffset',
    title: 'AddActorLocalOffset',
    subtitle: 'Move objeto na cena',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'vec', label: 'Vector', kind: 'vec3', hideInlineWhenUnwired: true },
      { id: 'x', label: 'X', kind: 'float', defaultValue: 0 },
      { id: 'y', label: 'Y', kind: 'float', defaultValue: 0 },
      { id: 'z', label: 'Z', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 225,
  },
  AddActorWorldRotation: {
    type: 'AddActorWorldRotation',
    title: 'AddActorWorldRotation',
    subtitle: 'Rotaciona objeto (graus)',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'vec', label: 'Vector', kind: 'vec3', hideInlineWhenUnwired: true },
      { id: 'x', label: 'Pitch X', kind: 'float', defaultValue: 0 },
      { id: 'y', label: 'Yaw Y', kind: 'float', defaultValue: 45 },
      { id: 'z', label: 'Roll Z', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 228,
  },
  SetActorScale3D: {
    type: 'SetActorScale3D',
    title: 'SetActorScale3D',
    subtitle: 'Define escala XYZ',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'vec', label: 'Vector', kind: 'vec3', hideInlineWhenUnwired: true },
      { id: 'x', label: 'X', kind: 'float', defaultValue: 1 },
      { id: 'y', label: 'Y', kind: 'float', defaultValue: 1 },
      { id: 'z', label: 'Z', kind: 'float', defaultValue: 1 },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 220,
  },
  AddImpulse: {
    type: 'AddImpulse',
    title: 'Add Impulse (RigidBody)',
    subtitle: 'Aplica força física',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'vec', label: 'Impulse', kind: 'vec3', hideInlineWhenUnwired: true },
      { id: 'x', label: 'FX', kind: 'float', defaultValue: 0 },
      { id: 'y', label: 'FY', kind: 'float', defaultValue: 6 },
      { id: 'z', label: 'FZ', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 225,
  },
  SetActorActive: {
    type: 'SetActorActive',
    title: 'Set Actor Active',
    subtitle: 'Ativa ou oculta objeto',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      { id: 'active', label: 'Active', kind: 'bool', defaultValue: true },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 205,
  },
  PrintString: {
    type: 'PrintString',
    title: 'Print String',
    subtitle: 'Envia log no Console',
    category: 'Ações & Física',
    headerColor: '#1e3a8a',
    inputs: [
      { id: 'exec', label: '', kind: 'exec' },
      {
        id: 'text',
        label: 'In String',
        kind: 'string',
        defaultValue: 'Blueprint executado!',
      },
    ],
    outputs: [{ id: 'exec', label: '', kind: 'exec' }],
    width: 225,
  },
  GetActorLocation: {
    type: 'GetActorLocation',
    title: 'Get Actor Location',
    subtitle: 'Posição atual do objeto',
    category: 'Input & Mundo',
    headerColor: '#14532d',
    inputs: [],
    outputs: [
      { id: 'vec', label: 'Location', kind: 'vec3' },
      { id: 'x', label: 'X', kind: 'float' },
      { id: 'y', label: 'Y', kind: 'float' },
      { id: 'z', label: 'Z', kind: 'float' },
    ],
    width: 200,
  },
  GetInputAxis: {
    type: 'GetInputAxis',
    title: 'Get Input Axis',
    subtitle: 'Eixo WASD / Setas (-1..1)',
    category: 'Input & Mundo',
    headerColor: '#14532d',
    inputs: [
      {
        id: 'axis',
        label: 'Axis',
        kind: 'string',
        defaultValue: 'Horizontal',
        enumOptions: [
          { value: 'Horizontal', label: 'Horizontal (A/D)' },
          { value: 'Vertical', label: 'Vertical (W/S)' },
        ],
      },
    ],
    outputs: [{ id: 'value', label: 'Axis Value', kind: 'float' }],
    width: 215,
  },
  IsKeyDown: {
    type: 'IsKeyDown',
    title: 'Is Key Pressed',
    subtitle: 'Retorna true se segurando',
    category: 'Input & Mundo',
    headerColor: '#14532d',
    inputs: [
      {
        id: 'key',
        label: 'Tecla',
        kind: 'string',
        defaultValue: 'Space',
        enumOptions: [
          { value: 'Space', label: 'Space' },
          { value: 'KeyW', label: 'W' },
          { value: 'KeyA', label: 'A' },
          { value: 'KeyS', label: 'S' },
          { value: 'KeyD', label: 'D' },
          { value: 'KeyE', label: 'E' },
          { value: 'ShiftLeft', label: 'Shift' },
        ],
      },
    ],
    outputs: [{ id: 'pressed', label: 'Pressed', kind: 'bool' }],
    width: 205,
  },
  MultiplyFloat: {
    type: 'MultiplyFloat',
    title: 'Multiply (Float)',
    subtitle: 'A × B',
    category: 'Matemática',
    headerColor: '#14532d',
    inputs: [
      { id: 'a', label: 'A', kind: 'float', defaultValue: 1 },
      { id: 'b', label: 'B', kind: 'float', defaultValue: 1 },
    ],
    outputs: [{ id: 'result', label: 'Result', kind: 'float' }],
    width: 190,
  },
  AddFloat: {
    type: 'AddFloat',
    title: 'Add (Float)',
    subtitle: 'A + B',
    category: 'Matemática',
    headerColor: '#14532d',
    inputs: [
      { id: 'a', label: 'A', kind: 'float', defaultValue: 0 },
      { id: 'b', label: 'B', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'result', label: 'Result', kind: 'float' }],
    width: 185,
  },
  CompareFloat: {
    type: 'CompareFloat',
    title: 'Compare Float',
    subtitle: 'Compara dois números',
    category: 'Matemática',
    headerColor: '#14532d',
    inputs: [
      { id: 'a', label: 'A', kind: 'float', defaultValue: 0 },
      {
        id: 'op',
        label: 'Op',
        kind: 'string',
        defaultValue: '>',
        enumOptions: [
          { value: '>', label: '> (Maior)' },
          { value: '<', label: '< (Menor)' },
          { value: '>=', label: '>=' },
          { value: '<=', label: '<=' },
          { value: '==', label: '== (Igual)' },
        ],
      },
      { id: 'b', label: 'B', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'result', label: 'Result', kind: 'bool' }],
    width: 205,
  },
  SineTime: {
    type: 'SineTime',
    title: 'Sine Wave (Time)',
    subtitle: 'Oscilação contínua',
    category: 'Matemática',
    headerColor: '#14532d',
    inputs: [
      { id: 'speed', label: 'Speed', kind: 'float', defaultValue: 2 },
      { id: 'amp', label: 'Amplitude', kind: 'float', defaultValue: 1 },
    ],
    outputs: [{ id: 'value', label: 'Value', kind: 'float' }],
    width: 200,
  },
  MakeVector3: {
    type: 'MakeVector3',
    title: 'Make Vector3',
    subtitle: 'Monta vetor (X, Y, Z)',
    category: 'Matemática',
    headerColor: '#14532d',
    inputs: [
      { id: 'x', label: 'X', kind: 'float', defaultValue: 0 },
      { id: 'y', label: 'Y', kind: 'float', defaultValue: 0 },
      { id: 'z', label: 'Z', kind: 'float', defaultValue: 0 },
    ],
    outputs: [{ id: 'vec', label: 'Vector', kind: 'vec3' }],
    width: 195,
  },
};

export function createBlueprintNode(
  type: BlueprintNodeType,
  x: number,
  y: number,
  id?: string
): BlueprintNode {
  const spec = BLUEPRINT_NODE_CATALOG[type];
  const inputs: Record<string, string | number | boolean> = {};
  for (const pin of spec.inputs) {
    if (pin.kind !== 'exec' && pin.defaultValue !== undefined) {
      inputs[pin.id] = pin.defaultValue;
    }
  }
  return {
    id: id || `bpn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    x,
    y,
    inputs,
  };
}

export function createDefaultBlueprintAsset(
  name = 'BP_ActorRotation'
): BlueprintAsset {
  const nBegin = createBlueprintNode('EventBeginPlay', 60, 60, 'bpn_begin');
  const nPrint = createBlueprintNode('PrintString', 320, 60, 'bpn_print');
  nPrint.inputs.text = 'Blueprint UE5 iniciado!';

  const nTick = createBlueprintNode('EventTick', 60, 220, 'bpn_tick');
  const nSpeed = createBlueprintNode('MultiplyFloat', 310, 320, 'bpn_mul');
  nSpeed.inputs.a = 60;
  nSpeed.inputs.b = 0.016;
  const nRot = createBlueprintNode('AddActorWorldRotation', 560, 210, 'bpn_rot');
  nRot.inputs.x = 0;
  nRot.inputs.y = 1;
  nRot.inputs.z = 0;

  const connections: BlueprintConnection[] = [
    {
      id: 'bpc_begin_print',
      fromNodeId: nBegin.id,
      fromPin: 'exec',
      toNodeId: nPrint.id,
      toPin: 'exec',
      kind: 'exec',
    },
    {
      id: 'bpc_tick_rot',
      fromNodeId: nTick.id,
      fromPin: 'exec',
      toNodeId: nRot.id,
      toPin: 'exec',
      kind: 'exec',
    },
    {
      id: 'bpc_delta_mul',
      fromNodeId: nTick.id,
      fromPin: 'delta',
      toNodeId: nSpeed.id,
      toPin: 'b',
      kind: 'float',
    },
    {
      id: 'bpc_mul_rot',
      fromNodeId: nSpeed.id,
      fromPin: 'result',
      toNodeId: nRot.id,
      toPin: 'y',
      kind: 'float',
    },
  ];

  return {
    id: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    nodes: [nBegin, nPrint, nTick, nSpeed, nRot],
    connections,
    resourcePath: `res://blueprints/${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.bp.json`,
  };
}

export function arePinsCompatible(
  fromKind: BlueprintPinKind,
  toKind: BlueprintPinKind
): boolean {
  if (fromKind === toKind) return true;
  // PrintString accepts numbers/booleans/vec3 into string pins
  if (
    toKind === 'string' &&
    (fromKind === 'float' || fromKind === 'bool' || fromKind === 'vec3')
  ) {
    return true;
  }
  return false;
}

export interface CompiledBlueprintResult {
  instance: ScriptRuntimeInstance | null;
  generatedCode: string;
  nodeCount: number;
  connectionCount: number;
  error?: string;
}

export function compileBlueprintAsset(
  bp: BlueprintAsset,
  api: ScriptEngineAPI
): CompiledBlueprintResult {
  const nodeMap = new Map<string, BlueprintNode>();
  for (const n of bp.nodes) {
    nodeMap.set(n.id, n);
  }

  const incomingByPin = new Map<string, BlueprintConnection>();
  const outgoingExecByPin = new Map<string, BlueprintConnection>();

  for (const c of bp.connections) {
    if (!nodeMap.has(c.fromNodeId) || !nodeMap.has(c.toNodeId)) continue;
    if (c.kind === 'exec') {
      outgoingExecByPin.set(`${c.fromNodeId}:${c.fromPin}`, c);
    } else {
      incomingByPin.set(`${c.toNodeId}:${c.toPin}`, c);
    }
  }

  // Generate readable UE5-equivalent code preview
  const lines: string[] = [
    `// Pixel Engine Blueprint Graph: ${bp.name}`,
    `// Nós: ${bp.nodes.length} | Conexões: ${bp.connections.length}`,
  ];

  const describeExecChain = (
    startNodeId: string,
    startPin: string,
    indent: string,
    visited: Set<string>
  ) => {
    let conn = outgoingExecByPin.get(`${startNodeId}:${startPin}`);
    let steps = 0;
    while (conn && steps < 48) {
      steps++;
      const target = nodeMap.get(conn.toNodeId);
      if (!target) break;
      const spec = BLUEPRINT_NODE_CATALOG[target.type];
      if (visited.has(target.id)) {
        lines.push(`${indent}// loop -> ${spec.title}`);
        break;
      }
      visited.add(target.id);
      if (target.type === 'Branch') {
        lines.push(`${indent}if (Branch.Condition) {`);
        describeExecChain(target.id, 'true', `${indent}  `, new Set(visited));
        lines.push(`${indent}} else {`);
        describeExecChain(target.id, 'false', `${indent}  `, new Set(visited));
        lines.push(`${indent}}`);
        break;
      } else {
        lines.push(`${indent}${spec.title}(...);`);
      }
      conn = outgoingExecByPin.get(`${target.id}:exec`);
    }
  };

  for (const node of bp.nodes) {
    if (
      node.type === 'EventBeginPlay' ||
      node.type === 'EventTick' ||
      node.type === 'EventOnKey' ||
      node.type === 'EventOnCollision'
    ) {
      lines.push('');
      lines.push(`event ${BLUEPRINT_NODE_CATALOG[node.type].title}() {`);
      describeExecChain(node.id, 'exec', '  ', new Set([node.id]));
      lines.push('}');
    }
  }

  const generatedCode = lines.join('\n');

  const hasAnyEvent = bp.nodes.some(
    (n) =>
      n.type === 'EventBeginPlay' ||
      n.type === 'EventTick' ||
      n.type === 'EventOnKey' ||
      n.type === 'EventOnCollision'
  );

  if (!hasAnyEvent) {
    return {
      instance: null,
      generatedCode,
      nodeCount: bp.nodes.length,
      connectionCount: bp.connections.length,
      error: 'Adicione ao menos um nó de Evento (BeginPlay, Tick, OnKey ou Collision).',
    };
  }

  interface EvalContext {
    self: ScriptGameObjectProxy;
    dt: number;
    otherName: string;
    cache: Map<string, unknown>;
    stack: Set<string>;
  }

  const evalOutput = (
    nodeId: string,
    pinId: string,
    ctx: EvalContext
  ): unknown => {
    const cacheKey = `${nodeId}:${pinId}`;
    if (ctx.cache.has(cacheKey)) return ctx.cache.get(cacheKey);
    if (ctx.stack.has(cacheKey)) return 0; // cycle safety
    ctx.stack.add(cacheKey);

    const node = nodeMap.get(nodeId);
    let result: unknown = 0;

    if (node) {
      switch (node.type) {
        case 'EventTick': {
          result = pinId === 'delta' ? ctx.dt : 0;
          break;
        }
        case 'EventOnCollision': {
          result = pinId === 'otherName' ? ctx.otherName : '';
          break;
        }
        case 'GetActorLocation': {
          const p = ctx.self.transform.position;
          if (pinId === 'vec') result = { x: p.x, y: p.y, z: p.z };
          else if (pinId === 'x') result = p.x;
          else if (pinId === 'y') result = p.y;
          else if (pinId === 'z') result = p.z;
          break;
        }
        case 'GetInputAxis': {
          const axis = String(evalInput(node, 'axis', ctx) || 'Horizontal');
          result = api.input.GetAxis(axis);
          break;
        }
        case 'IsKeyDown': {
          const key = String(evalInput(node, 'key', ctx) || 'Space');
          result = api.input.GetKey(key);
          break;
        }
        case 'MultiplyFloat': {
          const a = Number(evalInput(node, 'a', ctx)) || 0;
          const b = Number(evalInput(node, 'b', ctx)) || 0;
          result = a * b;
          break;
        }
        case 'AddFloat': {
          const a = Number(evalInput(node, 'a', ctx)) || 0;
          const b = Number(evalInput(node, 'b', ctx)) || 0;
          result = a + b;
          break;
        }
        case 'CompareFloat': {
          const a = Number(evalInput(node, 'a', ctx)) || 0;
          const b = Number(evalInput(node, 'b', ctx)) || 0;
          const op = String(evalInput(node, 'op', ctx) || '>');
          if (op === '>') result = a > b;
          else if (op === '<') result = a < b;
          else if (op === '>=') result = a >= b;
          else if (op === '<=') result = a <= b;
          else result = Math.abs(a - b) < 1e-4;
          break;
        }
        case 'SineTime': {
          const speed = Number(evalInput(node, 'speed', ctx)) || 1;
          const amp = Number(evalInput(node, 'amp', ctx)) || 1;
          result = Math.sin(api.time.elapsed * speed) * amp;
          break;
        }
        case 'MakeVector3': {
          const x = Number(evalInput(node, 'x', ctx)) || 0;
          const y = Number(evalInput(node, 'y', ctx)) || 0;
          const z = Number(evalInput(node, 'z', ctx)) || 0;
          result = { x, y, z };
          break;
        }
        default:
          result = 0;
      }
    }

    ctx.stack.delete(cacheKey);
    ctx.cache.set(cacheKey, result);
    return result;
  };

  const evalInput = (
    node: BlueprintNode,
    pinId: string,
    ctx: EvalContext
  ): unknown => {
    const conn = incomingByPin.get(`${node.id}:${pinId}`);
    if (conn) {
      return evalOutput(conn.fromNodeId, conn.fromPin, ctx);
    }
    if (node.inputs[pinId] !== undefined) {
      return node.inputs[pinId];
    }
    const spec = BLUEPRINT_NODE_CATALOG[node.type];
    return spec.inputs.find((p) => p.id === pinId)?.defaultValue;
  };

  const resolveVec3 = (
    node: BlueprintNode,
    ctx: EvalContext
  ): { x: number; y: number; z: number } => {
    const vecConn = incomingByPin.get(`${node.id}:vec`);
    if (vecConn) {
      const v = evalOutput(vecConn.fromNodeId, vecConn.fromPin, ctx) as
        | { x?: number; y?: number; z?: number }
        | undefined;
      if (v && typeof v === 'object') {
        return {
          x: Number(v.x) || 0,
          y: Number(v.y) || 0,
          z: Number(v.z) || 0,
        };
      }
    }
    return {
      x: Number(evalInput(node, 'x', ctx)) || 0,
      y: Number(evalInput(node, 'y', ctx)) || 0,
      z: Number(evalInput(node, 'z', ctx)) || 0,
    };
  };

  const runExecFrom = (
    startNodeId: string,
    startPin: string,
    ctx: EvalContext
  ) => {
    let conn = outgoingExecByPin.get(`${startNodeId}:${startPin}`);
    let guard = 0;
    while (conn && guard < 128) {
      guard++;
      const node = nodeMap.get(conn.toNodeId);
      if (!node) break;

      if (node.type === 'Branch') {
        const cond = Boolean(evalInput(node, 'condition', ctx));
        conn = outgoingExecByPin.get(`${node.id}:${cond ? 'true' : 'false'}`);
        continue;
      }

      if (node.type === 'AddActorLocalOffset') {
        const v = resolveVec3(node, ctx);
        ctx.self.transform.Translate(v.x, v.y, v.z);
      } else if (node.type === 'AddActorWorldRotation') {
        const v = resolveVec3(node, ctx);
        ctx.self.transform.Rotate(v.x, v.y, v.z);
      } else if (node.type === 'SetActorScale3D') {
        const v = resolveVec3(node, ctx);
        ctx.self.transform.scale.x = v.x;
        ctx.self.transform.scale.y = v.y;
        ctx.self.transform.scale.z = v.z;
      } else if (node.type === 'AddImpulse') {
        const v = resolveVec3(node, ctx);
        ctx.self.rigidbody.AddForce(v.x, v.y, v.z);
      } else if (node.type === 'SetActorActive') {
        ctx.self.active = Boolean(evalInput(node, 'active', ctx));
      } else if (node.type === 'PrintString') {
        const raw = evalInput(node, 'text', ctx);
        const msg =
          raw && typeof raw === 'object'
            ? JSON.stringify(raw)
            : String(raw ?? '');
        api.debug.log(`[${bp.name}] ${msg}`);
      }

      conn = outgoingExecByPin.get(`${node.id}:exec`);
    }
  };

  const beginNodes = bp.nodes.filter((n) => n.type === 'EventBeginPlay');
  const tickNodes = bp.nodes.filter((n) => n.type === 'EventTick');
  const keyNodes = bp.nodes.filter((n) => n.type === 'EventOnKey');
  const colNodes = bp.nodes.filter((n) => n.type === 'EventOnCollision');

  const instance: ScriptRuntimeInstance = {
    onStart: (self) => {
      const ctx: EvalContext = {
        self,
        dt: 0.016,
        otherName: '',
        cache: new Map(),
        stack: new Set(),
      };
      for (const n of beginNodes) {
        runExecFrom(n.id, 'exec', ctx);
      }
    },
    onUpdate: (self, dt) => {
      const ctx: EvalContext = {
        self,
        dt,
        otherName: '',
        cache: new Map(),
        stack: new Set(),
      };
      for (const n of tickNodes) {
        runExecFrom(n.id, 'exec', ctx);
      }
      for (const kn of keyNodes) {
        const keyCode = String(kn.inputs.key || 'Space');
        if (api.input.GetKeyDown(keyCode)) {
          runExecFrom(kn.id, 'exec', ctx);
        }
      }
    },
    onCollision: (self, other) => {
      const ctx: EvalContext = {
        self,
        dt: api.time.deltaTime,
        otherName: other.name,
        cache: new Map(),
        stack: new Set(),
      };
      for (const cn of colNodes) {
        runExecFrom(cn.id, 'exec', ctx);
      }
    },
    onTriggerEnter: (self, other) => {
      const ctx: EvalContext = {
        self,
        dt: api.time.deltaTime,
        otherName: other.name,
        cache: new Map(),
        stack: new Set(),
      };
      for (const cn of colNodes) {
        runExecFrom(cn.id, 'exec', ctx);
      }
    },
  };

  return {
    instance,
    generatedCode,
    nodeCount: bp.nodes.length,
    connectionCount: bp.connections.length,
  };
}
