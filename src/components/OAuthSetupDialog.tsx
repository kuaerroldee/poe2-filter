import { useEffect, useState } from 'react';
import { Copy, Check, X } from 'lucide-react';

interface Props {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  redirectUri: string;
}

export function OAuthSetupDialog({ dialogRef, redirectUri }: Props) {
  const [copied, setCopied] = useState(false);

  const emailTemplate = `Subject: OAuth 2.1 Confidential Client Request — Personal PoE 2 Filter Sync

Hello Grinding Gear Games Developer Support,

I would like to request an OAuth 2.1 confidential client for a personal Path of Exile 2 loot filter auto-sync tool so I can keep my online PS5 item filter updated with market prices.

Application Name: Wraeclast Profit Ledger (Personal PS5 Sync)
Client Type: Confidential Client (server-side token storage)
Requested Scopes: account:profile account:item_filter
Redirect URI: ${redirectUri}
Realm: poe2
Expected Usage: Personal use only — at most 1–2 hourly item-filter validation & update calls.

Thank you!`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const onClose = () => {
      dialog.returnValue = '';
    };
    dialog.addEventListener('close', onClose);

    // Light dismiss fallback for browsers lacking <dialog closedby="any"> (Safari)
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', onClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => dialog.removeEventListener('close', onClose);
  }, [dialogRef]);

  const copyTemplate = async () => {
    await navigator.clipboard.writeText(emailTemplate);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="oauth-guide-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-head">
        <h1 id="oauth-guide-title" className="dialog-title">GGG OAuth 2.1 Setup Guide</h1>
        <form method="dialog">
          <button type="submit" value="close" className="btn btn-sm" aria-label="Close setup guide">
            <X size={16} aria-hidden="true" />
          </button>
        </form>
      </div>

      <p className="surface-desc" style={{ marginBottom: '0.75rem' }}>
        Console filters auto-sync directly through Grinding Gear Games&apos; official Item Filter API once you have an approved confidential client. Until then, use the Day-1 Copy &amp; Paste flow on the Sync tab.
      </p>

      <ol className="steps-list" style={{ marginBottom: '1rem' }}>
        <li>Email the template below to <strong>oauth@grindinggear.com</strong> from your PoE account email.</li>
        <li>Once approved, paste your <strong>Client ID</strong> and <strong>Client Secret</strong> into the Sync tab form.</li>
        <li>Register this exact Redirect URI: <code className="mono">{redirectUri}</code></li>
        <li>Click <strong>Authorize PoE Account</strong>, pick your PoE 2 filter, and toggle hourly Auto-Sync.</li>
      </ol>

      <pre className="filter-code" style={{ maxBlockSize: '210px', marginBottom: '0.85rem' }}>
        {emailTemplate}
      </pre>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-primary" onClick={copyTemplate}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
          {copied ? 'Copied Email Template' : 'Copy Email Template'}
        </button>
        <form method="dialog">
          <button type="submit" value="done" className="btn" autoFocus>Done</button>
        </form>
      </div>
    </dialog>
  );
}
