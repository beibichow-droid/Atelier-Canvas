import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MultiAngleConfig } from '../../../../types';

interface HookState {
  slots: unknown[];
  cursor: number;
  effects: Array<{ deps?: unknown[]; cleanup?: () => void; fn?: () => void | (() => void) }>;
}

const hookStore = new Map<string, HookState>();
let activeKey = 'default';

function getState(): HookState {
  let state = hookStore.get(activeKey);
  if (!state) {
    state = { slots: [], cursor: 0, effects: [] };
    hookStore.set(activeKey, state);
  }
  return state;
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  return prev.some((item, index) => !Object.is(item, next[index]));
}

let deferEffects = false;
let deferredEffects: Array<{ key: string; index: number; effect: () => void | (() => void); deps?: unknown[] }> = [];

function runEffect(
  index: number,
  effect: () => void | (() => void),
  deps?: unknown[],
) {
  if (deferEffects) {
    deferredEffects.push({ key: activeKey, index, effect, deps });
    return;
  }
  const state = getState();
  const prev = state.effects[index];
  if (!prev || depsChanged(prev.deps, deps)) {
    prev?.cleanup?.();
    const cleanup = effect();
    state.effects[index] = {
      deps,
      cleanup: typeof cleanup === 'function' ? cleanup : undefined,
      fn: effect,
    };
  }
}

function flushDeferredEffects() {
  const queue = deferredEffects;
  deferredEffects = [];
  const prevKey = activeKey;
  for (const item of queue) {
    activeKey = item.key;
    runEffect(item.index, item.effect, item.deps);
  }
  activeKey = prevKey;
}

function unmountAll() {
  for (const state of hookStore.values()) {
    for (const entry of state.effects) {
      entry?.cleanup?.();
    }
  }
  hookStore.clear();
}

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react');
  const mockReact = {
    ...actual,
    memo: <T,>(component: T) => component,
    forwardRef: <T, P>(render: (props: P, ref: React.Ref<T>) => React.ReactNode) => {
      const wrapped = (props: P & { ref?: React.Ref<T> }) =>
        render(props, props.ref ?? null);
      return wrapped;
    },
    useState: <T,>(initial: T | (() => T)) => {
      const state = getState();
      const index = state.cursor++;
      if (!(index in state.slots)) {
        state.slots[index] =
          typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (next: T | ((prev: T) => T)) => {
        const current = state.slots[index] as T;
        state.slots[index] =
          typeof next === 'function' ? (next as (prev: T) => T)(current) : next;
      };
      return [state.slots[index] as T, setState] as const;
    },
    useRef: <T,>(initial: T) => {
      const state = getState();
      const index = state.cursor++;
      if (!(index in state.slots)) {
        state.slots[index] = { current: initial };
      }
      return state.slots[index] as { current: T };
    },
    useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps: unknown[]) => {
      const state = getState();
      const index = state.cursor++;
      const prev = state.slots[index] as { fn: T; deps: unknown[] } | undefined;
      if (!prev || depsChanged(prev.deps, deps)) {
        state.slots[index] = { fn, deps };
      }
      return (state.slots[index] as { fn: T }).fn;
    },
    useMemo: <T,>(factory: () => T, deps: unknown[]) => {
      const state = getState();
      const index = state.cursor++;
      const prev = state.slots[index] as { value: T; deps: unknown[] } | undefined;
      if (!prev || depsChanged(prev.deps, deps)) {
        state.slots[index] = { value: factory(), deps };
      }
      return (state.slots[index] as { value: T }).value;
    },
    useEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
      const index = getState().cursor++;
      runEffect(index, effect, deps);
    },
    useLayoutEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
      const index = getState().cursor++;
      runEffect(index, effect, deps);
    },
    useImperativeHandle: <T,>(
      ref: React.Ref<T> | null | undefined,
      init: () => T,
    ) => {
      const value = init();
      if (typeof ref === 'function') ref(value);
      else if (ref && typeof ref === 'object') {
        (ref as { current: T }).current = value;
      }
    },
  };
  return {
    ...mockReact,
    default: mockReact,
  };
});

vi.mock('../../../UI/lightControl/useRelightPreviewThumb', () => ({
  useRelightPreviewThumb: () => 'data:image/jpeg;base64,thumb',
}));

vi.mock('../../../../i18n/uiLanguage', () => ({
  tUi: (text: string) => text,
  useUiLanguage: () => 'zh-CN',
}));

import { MultiAngleController } from '../../MultiAngleController';
import {
  DraggableAnglePreview,
  type DraggableAnglePreviewHandle,
} from '../DraggableAnglePreview';
import {
  AngleControlRow,
  type AngleControlRowHandle,
} from '../AngleControlRow';

type El = React.ReactElement<Record<string, any>>;

function findElement(node: React.ReactNode, predicate: (el: El) => boolean): El | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const el = node as El;
  if (predicate(el)) return el;
  return findElement(el.props.children, predicate);
}

function findAllElements(node: React.ReactNode, predicate: (el: El) => boolean): El[] {
  const result: El[] = [];
  const walk = (current: React.ReactNode) => {
    if (Array.isArray(current)) {
      current.forEach(walk);
      return;
    }
    if (!React.isValidElement(current)) return;
    const el = current as El;
    if (predicate(el)) result.push(el);
    walk(el.props.children);
  };
  walk(node);
  return result;
}

function attachRef(ref: unknown, value: unknown) {
  if (typeof ref === 'function') ref(value);
  else if (ref && typeof ref === 'object') {
    (ref as { current: unknown }).current = value;
  }
}

function makeFakeDomNode(initialValue = '') {
  return {
    style: {} as Record<string, string>,
    textContent: '',
    value: initialValue,
    hasPointerCapture: vi.fn(() => true),
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  };
}

function renderWithKey<T>(key: string, fn: () => T): T {
  const prevKey = activeKey;
  activeKey = key;
  getState().cursor = 0;
  try {
    return fn();
  } finally {
    activeKey = prevKey;
  }
}

describe('MultiAngle drag performance', () => {
  let rafQueue: FrameRequestCallback[] = [];
  let windowListeners: Map<string, Set<(event: unknown) => void>>;

  beforeEach(() => {
    unmountAll();
    rafQueue = [];
    windowListeners = new Map();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      const index = id - 1;
      if (index >= 0 && index < rafQueue.length) {
        rafQueue[index] = () => {};
      }
    });
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: (event: unknown) => void) => {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set());
        windowListeners.get(type)!.add(listener);
      },
      removeEventListener: (type: string, listener: (event: unknown) => void) => {
        windowListeners.get(type)?.delete(listener);
      },
    });
  });

  function mountController(initialConfig: MultiAngleConfig) {
    const onConfigChange = vi.fn();
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const cubeDom = makeFakeDomNode();
    const stageDom = makeFakeDomNode();
    const sliderDom = new Map<
      string,
      {
        input: ReturnType<typeof makeFakeDomNode>;
        bar: ReturnType<typeof makeFakeDomNode>;
        thumb: ReturnType<typeof makeFakeDomNode>;
        output: ReturnType<typeof makeFakeDomNode>;
      }
    >();

    const renderTree = (config: MultiAngleConfig, isOpen = true) => {
      deferredEffects = [];
      deferEffects = true;
      const tree = renderWithKey('controller', () =>
        MultiAngleController({
          config,
          onConfigChange,
          onConfirm,
          onClose,
          isDark: true,
          isVisible: true,
          isOpen,
          previewImageUrl: 'https://example.com/char.jpg',
        }),
      ) as El | null;
      if (!tree) {
        deferEffects = false;
        flushDeferredEffects();
        return null;
      }

      const previewEl = findElement(tree, (el) => el.type === DraggableAnglePreview)!;
      const previewTree = renderWithKey('preview', () =>
        (DraggableAnglePreview as unknown as (p: Record<string, unknown>) => El)({
          ...previewEl.props,
          ref: previewEl.ref,
        }),
      );
      const stageEl = findElement(previewTree, (el) => el.props.role === 'application')!;
      attachRef(stageEl.ref, stageDom);
      const cubeContainer = findElement(previewTree, (el) =>
        String(el.props.className || '').includes('preserve-3d'),
      )!;
      attachRef(cubeContainer.ref, cubeDom);
      const resetButton = findElement(previewTree, (el) => el.props.title === '重置角度与缩放')!;

      const rowEls = findAllElements(tree, (el) => el.type === AngleControlRow);
      const sliders: Record<
        string,
        {
          inputEl: El;
          dom: {
            input: ReturnType<typeof makeFakeDomNode>;
            bar: ReturnType<typeof makeFakeDomNode>;
            thumb: ReturnType<typeof makeFakeDomNode>;
            output: ReturnType<typeof makeFakeDomNode>;
          };
        }
      > = {};
      for (const rowEl of rowEls) {
        const label = String(rowEl.props.label);
        if (!sliderDom.has(label)) {
          sliderDom.set(label, {
            input: makeFakeDomNode(String(rowEl.props.value)),
            bar: makeFakeDomNode(),
            thumb: makeFakeDomNode(),
            output: makeFakeDomNode(),
          });
        }
        const dom = sliderDom.get(label)!;
        const rowTree = renderWithKey(`row:${label}`, () =>
          (AngleControlRow as unknown as (p: Record<string, unknown>) => El)({
            ...rowEl.props,
            ref: rowEl.ref,
          }),
        );
        const inputEl = findElement(rowTree, (el) => el.type === 'input')!;
        const outputEl = findElement(rowTree, (el) => el.type === 'output')!;
        const trackSpans = findAllElements(
          rowTree,
          (el) => el.type === 'span' && Boolean(el.ref),
        );
        attachRef(inputEl.ref, dom.input);
        attachRef(outputEl.ref, dom.output);
        attachRef(trackSpans[0].ref, dom.bar);
        attachRef(trackSpans[1].ref, dom.thumb);
        sliders[label] = { inputEl, dom };
      }

      // refs 全部挂载完成后再统一执行 layout/effect（与真实 React commit 阶段一致）
      deferEffects = false;
      flushDeferredEffects();

      const closeButton = findElement(tree, (el) => el.props['aria-label'] === '关闭角度面板')!;
      const submitButton = findElement(tree, (el) => 'data-angle-submit' in el.props)!;

      return {
        stageEl,
        cubeDom,
        stageDom,
        sliders,
        resetButton,
        closeButton,
        submitButton,
        previewHandle: (previewEl.ref as { current: DraggableAnglePreviewHandle }).current,
        rotationHandle: (
          rowEls[0].ref as { current: AngleControlRowHandle }
        ).current,
      };
    };

    const view = renderTree(initialConfig)!;
    return { view, renderTree, onConfigChange, onConfirm, onClose };
  }

  it('batches cube drag into rAF GPU transforms with zero parent commits until release', () => {
    const base: MultiAngleConfig = {
      rotation: 0,
      tilt: 0,
      scale: 1,
      isActive: false,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    };
    const { view, onConfigChange } = mountController(base);

    expect(view.cubeDom.style.transform).toBe('scale(1.2) rotateX(0deg) rotateY(0deg)');
    expect(view.cubeDom.style.transition).toBe('none');

    view.stageEl.props.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
      stopPropagation: vi.fn(),
      currentTarget: view.stageDom,
    });
    expect(view.cubeDom.style.willChange).toBe('transform');
    expect(view.cubeDom.style.transition).toBe('none');

    // 同一帧内连续 3 次 pointerMove 仅入队 1 个 rAF
    view.stageEl.props.onPointerMove({ pointerId: 1, clientX: 110, clientY: 104 });
    view.stageEl.props.onPointerMove({ pointerId: 1, clientX: 125, clientY: 110 });
    view.stageEl.props.onPointerMove({ pointerId: 1, clientX: 131, clientY: 115 });
    expect(rafQueue).toHaveLength(1);
    expect(onConfigChange).not.toHaveBeenCalled();

    // 触发 rAF：立方体获得浮点角度，右侧数值同步更新，仍零父级提交
    rafQueue.shift()!(16);
    expect(view.cubeDom.style.transform).toBe(
      'scale(1.2) rotateX(-6.75deg) rotateY(15.5deg)',
    );
    expect(view.sliders['旋转'].dom.output.textContent).toBe('16°');
    expect(view.sliders['倾斜'].dom.output.textContent).toBe('7°');
    expect(view.sliders['旋转'].dom.thumb.style.transform).toContain('translate3d(');
    expect(onConfigChange).not.toHaveBeenCalled();

    // 松手后对齐整数角度、关闭 willChange，并只提交一次
    view.stageEl.props.onPointerUp({
      pointerId: 1,
      currentTarget: view.stageDom,
    });
    expect(view.cubeDom.style.transform).toBe('scale(1.2) rotateX(-7deg) rotateY(16deg)');
    expect(view.cubeDom.style.willChange).toBe('auto');
    expect(onConfigChange).toHaveBeenCalledTimes(1);
    expect(onConfigChange).toHaveBeenCalledWith({
      rotation: 16,
      tilt: 7,
      scale: 1,
      isActive: true,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    });
  });

  it('skips parent commit on click without drag or drag returning to original angle', () => {
    const base: MultiAngleConfig = {
      rotation: 37,
      tilt: 14,
      scale: 1,
      isActive: false,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    };
    const { view, onConfigChange } = mountController(base);

    // 单纯点击松手
    view.stageEl.props.onPointerDown({
      button: 0,
      pointerId: 2,
      clientX: 50,
      clientY: 50,
      stopPropagation: vi.fn(),
      currentTarget: view.stageDom,
    });
    view.stageEl.props.onPointerUp({ pointerId: 2, currentTarget: view.stageDom });
    expect(onConfigChange).not.toHaveBeenCalled();

    // 拖开再拖回原角度
    view.stageEl.props.onPointerDown({
      button: 0,
      pointerId: 3,
      clientX: 50,
      clientY: 50,
      stopPropagation: vi.fn(),
      currentTarget: view.stageDom,
    });
    view.stageEl.props.onPointerMove({ pointerId: 3, clientX: 80, clientY: 60 });
    rafQueue.shift()!(16);
    view.stageEl.props.onPointerMove({ pointerId: 3, clientX: 50, clientY: 50 });
    rafQueue.shift()!(32);
    view.stageEl.props.onPointerUp({ pointerId: 3, currentTarget: view.stageDom });
    expect(onConfigChange).not.toHaveBeenCalled();
  });

  it('updates cube instantly without transition during slider drag and commits once on release', () => {
    const base: MultiAngleConfig = {
      rotation: 0,
      tilt: 0,
      scale: 1,
      isActive: false,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    };
    const { view, onConfigChange } = mountController(base);
    const rotationSlider = view.sliders['旋转'];

    rotationSlider.inputEl.props.onPointerDown({
      button: 0,
      pointerId: 5,
      stopPropagation: vi.fn(),
    });
    rotationSlider.dom.input.value = '25';
    rotationSlider.inputEl.props.onChange({ target: rotationSlider.dom.input });
    rotationSlider.dom.input.value = '42';
    rotationSlider.inputEl.props.onChange({ target: rotationSlider.dom.input });

    expect(view.cubeDom.style.transition).toBe('none');
    expect(view.cubeDom.style.transform).toBe('scale(1.2) rotateX(0deg) rotateY(42deg)');
    expect(rotationSlider.dom.output.textContent).toBe('42°');
    expect(onConfigChange).not.toHaveBeenCalled();

    // 通过 window pointerup 结束（模拟拖出滑块外松开）
    const listeners = windowListeners.get('pointerup');
    expect(listeners?.size).toBe(1);
    for (const listener of listeners!) listener({ pointerId: 5 });

    expect(onConfigChange).toHaveBeenCalledTimes(1);
    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ rotation: 42, tilt: 0, scale: 1, isActive: true }),
    );
    expect(windowListeners.get('pointerup')?.size).toBe(0);
  });

  it('does not reset dirty draft on new equal-value config object and does not overwrite confirm on unmount', () => {
    const base: MultiAngleConfig = {
      rotation: 60,
      tilt: 35,
      scale: 1,
      isActive: false,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    };
    const { view, renderTree, onConfigChange, onConfirm, onClose } = mountController(base);

    // 拖拽立方体但不松手
    view.stageEl.props.onPointerDown({
      button: 0,
      pointerId: 7,
      clientX: 100,
      clientY: 100,
      stopPropagation: vi.fn(),
      currentTarget: view.stageDom,
    });
    view.stageEl.props.onPointerMove({ pointerId: 7, clientX: 60, clientY: 60 });
    rafQueue.shift()!(16);

    // 父组件重新渲染传入新对象引用（数值未变），草稿不应被覆盖
    const rerendered = renderTree({ ...base })!;
    expect(rerendered.sliders['旋转'].dom.output.textContent).toBe('40°');

    // 直接点确认提交最新草稿，随后卸载不能再触发 onConfigChange 覆盖 onConfirm
    rerendered.submitButton.props.onClick();
    expect(onConfigChange).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ rotation: 40, tilt: 17, isActive: true }),
    );

    unmountAll();
    expect(onConfigChange).toHaveBeenCalledTimes(1);
  });

  it('flushes dirty draft when closing panel and animates smoothly on reset', () => {
    const base: MultiAngleConfig = {
      rotation: 10,
      tilt: 5,
      scale: 1,
      isActive: false,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    };
    const { view, renderTree, onConfigChange, onClose } = mountController(base);

    view.stageEl.props.onPointerDown({
      button: 0,
      pointerId: 9,
      clientX: 100,
      clientY: 100,
      stopPropagation: vi.fn(),
      currentTarget: view.stageDom,
    });
    view.stageEl.props.onPointerMove({ pointerId: 9, clientX: 120, clientY: 120 });
    rafQueue.shift()!(16);

    view.closeButton.props.onClick();
    expect(onConfigChange).toHaveBeenCalledTimes(1);
    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ rotation: 20, tilt: 14, isActive: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    // 点击重置应重新开启平滑过渡动画
    const updated = renderTree({
      rotation: 20,
      tilt: 14,
      scale: 1,
      isActive: true,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    })!;
    updated.resetButton.props.onClick({ stopPropagation: vi.fn() });
    const afterReset = renderTree({
      rotation: 60,
      tilt: 35,
      scale: 1,
      isActive: true,
      viewMode: 'subject',
      angleProtocol: 'wavespeed-v1',
    })!;
    expect(afterReset.cubeDom.style.transition).toBe(
      'transform 320ms cubic-bezier(0.2, 1, 0.3, 1)',
    );
    expect(afterReset.cubeDom.style.transform).toBe(
      'scale(1.2) rotateX(-35deg) rotateY(60deg)',
    );
  });
});
