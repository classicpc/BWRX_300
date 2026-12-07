import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

type ExhibitModalProps = {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
};

// Render Radix dialogs inside the `.museum` wrapper instead of at document.body.
// That keeps the modal inside the simulator's visual stacking context and lets the
// exhibit styles apply consistently even though the legacy simulator owns much of the DOM.
export function ExhibitModal({ title, open, onClose, children }: Readonly<ExhibitModalProps>) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHost(document.querySelector<HTMLElement>('.museum'));
  }, []);

  if (!host) return null;

  return <Dialog.Root open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <Dialog.Portal container={host}>
      <Dialog.Overlay className="exhibit-backdrop">
        <Dialog.Content className="exhibit-dialog" aria-describedby={undefined}>
          <div className="dialog-header">
            <Dialog.Title>{title}</Dialog.Title>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close"><X /></Button>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Overlay>
    </Dialog.Portal>
  </Dialog.Root>;
}