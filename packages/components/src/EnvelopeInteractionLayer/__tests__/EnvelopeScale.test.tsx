/**
 * AUTOMATION LANES (2026-12-15): the envelope parts take a value SCALE, so
 * a lane can automate something that is not in dB. The default is the clip
 * envelope's dB curve; the pan scale is linear, left at the top.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { EnvelopeInteractionLayer } from '../EnvelopeInteractionLayer';
import { PAN_ENVELOPE_SCALE, DB_ENVELOPE_SCALE } from '../../utils/envelope';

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
