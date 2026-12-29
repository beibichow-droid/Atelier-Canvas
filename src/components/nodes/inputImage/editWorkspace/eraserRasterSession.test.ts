import { expect, it, vi } from 'vitest';
import { createEraserRasterSession } from './eraserRasterSession';
import { paintEditImageEraserDot } from '../utils/editImageEraserBrush';
vi.mock('../utils/editImageEraserBrush', async importOriginal => ({
  ...await importOriginal<typeof import('../utils/editImageEraserBrush')>(), paintEditImageEraserDot: vi.fn(),
}));
const brush = { width: 10, opacity: 50, feather: 2 };
function fixture() {
  vi.mocked(paintEditImageEraserDot).mockClear();
  const ctx = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), globalCompositeOperation: 'source-over' };
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const session = createEraserRasterSession(() => canvas), image = {} as CanvasImageSource;
  session.load(image, 100, 100); return { session, ctx, canvas, image };
}
it('does not draw before load or after reset', () => {
  const f = fixture(); f.session.reset(); expect(f.session.begin({ x: 0, y: 0 }, brush)).toBe(false);
  expect(f.session.move({ x: 10, y: 10 })).toBe(false); expect(f.session.snapshotCurrent()()).toBe(false);
});
it('draws only new stamps without clearing or redrawing the base', () => {
  const f = fixture(); f.session.begin({ x: 0, y: 0 }, brush);
  for (let i = 1; i <= 100; i++) f.session.move({ x: i, y: 0 });
  expect(f.ctx.drawImage).toHaveBeenCalledTimes(1); expect(paintEditImageEraserDot).toHaveBeenCalledTimes(101);
  expect(f.ctx.save).toHaveBeenCalledTimes(101); expect(f.ctx.restore).toHaveBeenCalledTimes(101);
});
it('keeps spacing/interpolation and brush opacity/feather on a stroke', () => {
  const f = fixture(); const current = { ...brush }; f.session.begin({ x: 0, y: 0 }, current); current.opacity = 100;
  f.session.move({ x: 10, y: 0 });
  expect(vi.mocked(paintEditImageEraserDot).mock.calls.map(c => c.slice(1))).toEqual([
    [0, 0, 5, 2, 0.5], [5, 0, 5, 2, 0.5], [10, 0, 5, 2, 0.5],
  ]);
});
it('ignores subpixel repeat samples without invalidating a finished snapshot unnecessarily', () => {
  const f = fixture(); f.session.begin({ x: 5, y: 5 }, brush); expect(f.session.move({ x: 5.1, y: 5 })).toBe(false);
  expect(paintEditImageEraserDot).toHaveBeenCalledTimes(1); expect(f.session.finish()).toBe(true);
  const valid = f.session.snapshotCurrent(); expect(valid()).toBe(true); expect(f.session.finish()).toBe(false); expect(valid()).toBe(true);
});
it('new stroke invalidates the previous save before any additional export starts', () => {
  const f = fixture(); f.session.begin({ x: 0, y: 0 }, brush); f.session.finish(); const valid = f.session.snapshotCurrent();
  expect(valid()).toBe(true); f.session.begin({ x: 10, y: 0 }, brush); expect(valid()).toBe(false);
  f.session.finish(); expect(valid()).toBe(false); expect(f.session.snapshotCurrent()()).toBe(true);
});
it('a drawing snapshot cannot be published mid-stroke', () => {
  const f = fixture(); f.session.begin({ x: 0, y: 0 }, brush); expect(f.session.snapshotCurrent()()).toBe(false);
});
it('external content reload invalidates the old working copy', () => {
  const f = fixture(); const valid = f.session.snapshotCurrent(); f.session.load(f.image, 200, 150);
  expect(valid()).toBe(false); expect(f.canvas.width).toBe(200); expect(f.canvas.height).toBe(150);
});
it('restores context state when a stamp throws', () => {
  const f = fixture(); vi.mocked(paintEditImageEraserDot).mockImplementationOnce(() => { throw new Error('draw'); });
  expect(() => f.session.begin({ x: 0, y: 0 }, brush)).toThrow('draw'); expect(f.ctx.restore).toHaveBeenCalledOnce();
});
it('missing canvas does not activate a session', () => {
  const session = createEraserRasterSession(() => null); expect(session.load({} as CanvasImageSource, 10, 10)).toBe(false);
  expect(session.snapshotCurrent()()).toBe(false);
});
