import { AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';

/** Shared language for discarding a card edit; each surface owns its return. */
export function CardEditDiscardContent({ cardName }: { cardName?: string }) {
  return <>
    <AlertDialogTitle>Discard unsaved card changes?</AlertDialogTitle>
    <AlertDialogDescription>Discarding edits to {cardName ? `“${cardName}”` : 'this card'} will not change saved work. Keep editing to save these changes.</AlertDialogDescription>
  </>;
}
