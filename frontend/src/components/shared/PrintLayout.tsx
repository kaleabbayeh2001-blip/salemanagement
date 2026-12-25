import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';

interface PrintLayoutProps {
  children: React.ReactNode;
  onClose: () => void;
}

const STYLE_ID = 'print-layout-style';

const PRINT_CSS = `
@media print {
  body > *:not(#print-root) { display: none !important; }
  #print-root { display: block !important; }
  @page { size: A4; margin: 1.5cm; }
}
`;

const PrintLayout: React.FC<PrintLayoutProps> = ({ children, onClose }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  if (!containerRef.current) {
    const div = document.createElement('div');
    div.id = 'print-root';
    document.body.appendChild(div);
    containerRef.current = div;
  }

  useEffect(() => {
    // Inject print styles once
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = PRINT_CSS;
      document.head.appendChild(style);
    }

    // Trigger print after portal is painted
    window.print();

    return () => {
      // Remove the portal container on unmount
      if (containerRef.current && document.body.contains(containerRef.current)) {
        document.body.removeChild(containerRef.current);
      }
      containerRef.current = null;
    };
  }, []);

  return ReactDOM.createPortal(
    <>
      {children}
      <div className="print:hidden mt-4">
        <button className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </>,
    containerRef.current
  );
};

export default PrintLayout;
