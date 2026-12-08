import { useState, useEffect } from 'react';
import { OPEN_PLOT_SPECTRUM_EVENT } from '../macros/macroActions';

export interface UsePlotSpectrumListenerReturn {
  isPlotSpectrumOpen: boolean;
  setIsPlotSpectrumOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

/** Whether the Plot spectrum window is open, and the macro step's way in:
 *  the `Plot spectrum` macro action fires OPEN_PLOT_SPECTRUM_EVENT on the
 *  window (the runner reaches only the tracks reducer), and this opens it. */
export function usePlotSpectrumListener(): UsePlotSpectrumListenerReturn {
  const [isPlotSpectrumOpen, setIsPlotSpectrumOpen] = useState(false);

  useEffect(() => {
    const handler = () => setIsPlotSpectrumOpen(true);
    window.addEventListener(OPEN_PLOT_SPECTRUM_EVENT, handler);
    return () => window.removeEventListener(OPEN_PLOT_SPECTRUM_EVENT, handler);
  }, []);

  return { isPlotSpectrumOpen, setIsPlotSpectrumOpen };
}
