/**
 * AUTOMATION LANES (2026-12-15): the envelope parts take a value SCALE, so
 * a lane can automate something that is not in dB. The default is the clip
 * envelope's dB curve; the pan scale is linear, left at the top.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { EnvelopeInteractionLayer } from '../EnvelopeInteractionLayer';
import { PAN_ENVELOPE_SCALE, DB_ENVELOPE_SCALE, linearEnvelopeScale } from '../../utils/envelope';
import { EnvelopeOverlay } from '../../EnvelopeOverlay/EnvelopeOverlay';

afterEach(cleanup);

// 103px: the pan scale keeps 5px clear at each end so a point at hard
// left or right is drawn whole — 93px between 5 and 98, the centre at 51.5
const H = 103;
const layer = (c: HTMLElement) => c.firstElementChild as HTMLElement;
const last = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls[fn.mock.calls.length - 1][0] as { time: number; db: number }[];

describe('an envelope on the pan scale', () => {
  it('maps left to the top, centre to the middle, right to the bottom, and back — 5px clear of each edge', () => {
    expect(PAN_ENVELOPE_SCALE.toY(-100, H)).toBe(5);
    expect(PAN_ENVELOPE_SCALE.toY(0, H)).toBe(51.5);
    expect(PAN_ENVELOPE_SCALE.toY(100, H)).toBe(98);
    expect(PAN_ENVELOPE_SCALE.fromY(28.25, H)).toBe(-50);
    expect(PAN_ENVELOPE_SCALE.fromY(0, H)).toBe(-100);
    expect(PAN_ENVELOPE_SCALE.fromY(140, H)).toBe(100);
    expect(PAN_ENVELOPE_SCALE.format(0)).toBe('Centre');
    expect(PAN_ENVELOPE_SCALE.format(-40)).toBe('40% left');
    expect(DB_ENVELOPE_SCALE.format(-Infinity)).toBe('-∞ dB');
  });

  it('a click on the empty line adds a centred point', () => {
    const onChange = vi.fn();
    const { container } = render(
      <EnvelopeInteractionLayer envelopePoints={[]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={PAN_ENVELOPE_SCALE} />,
    );
    fireEvent.mouseDown(layer(container), { clientX: 500, clientY: 51.5 });
    fireEvent.mouseUp(document, { clientX: 500, clientY: 51.5 });
    expect(last(onChange)[0].time).toBeCloseTo(5, 3);
    expect(last(onChange)[0].db).toBeCloseTo(0, 3);
  });

  it('a point dragged to the top is hard left, to the bottom hard right — never silence', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <EnvelopeInteractionLayer envelopePoints={[{ time: 5, db: 0 }]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={PAN_ENVELOPE_SCALE} />,
    );
    fireEvent.mouseDown(layer(container), { clientX: 500, clientY: 50 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: 20 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: -10 });
    fireEvent.mouseUp(document, { clientX: 500, clientY: -10 });
    expect(last(onChange)[0].db).toBe(-100);
    rerender(
      <EnvelopeInteractionLayer envelopePoints={[{ time: 5, db: 0 }]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={PAN_ENVELOPE_SCALE} />,
    );
    fireEvent.mouseDown(layer(container), { clientX: 500, clientY: 50 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: 80 });
    fireEvent.mouseMove(document, { clientX: 500, clientY: 120 });
    fireEvent.mouseUp(document, { clientX: 500, clientY: 120 });
    expect(last(onChange)[0].db).toBe(100);
  });
});

// EFFECT PARAMETERS (2026-12-15): a parameter is a plain number between a
// minimum and a maximum, the maximum at the top; with no points the line
// rests at the parameter's own value, which is not 0 for most of them
describe('an envelope on a linear scale', () => {
  const ratio = linearEnvelopeScale({ min: 1, max: 20, rest: 4, format: (v) => `${v.toFixed(1)}:1` });

  it('maps the maximum to the top and the minimum to the bottom, 5px clear of each edge, and back', () => {
    expect(ratio.toY(20, H)).toBe(5);
    expect(ratio.toY(1, H)).toBe(98);
    expect(ratio.toY(10.5, H)).toBe(51.5);
    expect(ratio.fromY(51.5, H)).toBeCloseTo(10.5, 6);
    expect(ratio.fromY(-20, H)).toBe(20);
    expect(ratio.fromY(500, H)).toBe(1);
    expect(ratio.clamp(99)).toBe(20);
    expect(ratio.clamp(-3)).toBe(1);
    expect(ratio.format(4)).toBe('4.0:1');
    expect(ratio.rest).toBe(4);
  });

  it('with no points the line is drawn at the rest value, not at 0', () => {
    const { container } = render(
      <EnvelopeOverlay points={[]} duration={10} width={1000} height={H} lineColor="#0f0" pointColor="#0f0" scale={ratio} />,
    );
    const d = Array.from(container.querySelectorAll('path')).map((p) => p.getAttribute('d') ?? '').find((x) => x.startsWith('M 0,'))!;
    expect(d).toBe(`M 0,${ratio.toY(4, H)} L 1000,${ratio.toY(4, H)}`);
  });

  it('a click on the empty line adds a point at the rest value', () => {
    const onChange = vi.fn();
    const y = ratio.toY(4, H);
    const { container } = render(
      <EnvelopeInteractionLayer envelopePoints={[]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={ratio} />,
    );
    fireEvent.mouseDown(layer(container), { clientX: 500, clientY: y });
    fireEvent.mouseUp(document, { clientX: 500, clientY: y });
    expect(last(onChange)[0].db).toBeCloseTo(4, 3);
  });

  it('the dB and pan scales rest at 0', () => {
    expect(DB_ENVELOPE_SCALE.rest ?? 0).toBe(0);
    expect(PAN_ENVELOPE_SCALE.rest ?? 0).toBe(0);
  });
});

// 2026-12-16 (clearing envelope points from a lane's right-click menu): a
// right press on an envelope opens a menu — it must never edit the line
describe('only the left button edits an envelope', () => {
  it('a right or middle press on the line adds no point, and on a point deletes none', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <EnvelopeInteractionLayer envelopePoints={[]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={PAN_ENVELOPE_SCALE} />,
    );
    for (const button of [2, 1]) {
      fireEvent.mouseDown(layer(container), { button, clientX: 500, clientY: 51.5 });
      fireEvent.mouseUp(document, { button, clientX: 500, clientY: 51.5 });
    }
    expect(onChange).not.toHaveBeenCalled();
    rerender(
      <EnvelopeInteractionLayer envelopePoints={[{ time: 5, db: 0 }]} onEnvelopePointsChange={onChange} width={1000} height={H} duration={10} scale={PAN_ENVELOPE_SCALE} />,
    );
    fireEvent.mouseDown(layer(container), { button: 2, clientX: 500, clientY: 51.5 });
    fireEvent.mouseUp(document, { button: 2, clientX: 500, clientY: 51.5 });
    expect(onChange).not.toHaveBeenCalled();
    // The left button still does: a click on the point deletes it
    fireEvent.mouseDown(layer(container), { button: 0, clientX: 500, clientY: 51.5 });
    fireEvent.mouseUp(document, { button: 0, clientX: 500, clientY: 51.5 });
    expect(last(onChange)).toEqual([]);
  });
});

