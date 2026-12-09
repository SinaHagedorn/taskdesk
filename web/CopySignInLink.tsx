import { useState } from 'react';

/** Browser sign-in links and device codes can also be selected when clipboard access is blocked. */
export function CopySignInLink(props: { url: string } | { code: string }) {
  const isCode = 'code' in props;
  const value = 'code' in props ? props.code : props.url;
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setManual(false);
    } catch {
      setCopied(false);
      setManual(true);
    }
  };

  return (
    <>
      <button type="button" className="btn sm" aria-label={isCode ? 'Copy sign-in code' : undefined} onClick={() => void copy()}>
        {isCode ? `${value} · Copy` : 'Copy link'}
      </button>
      {copied && <span className="tm-note" role="status">{isCode ? 'Code copied' : 'Link copied'}</span>}
      {manual && (
        <input
          className="sign-in-link-field"
          aria-label={isCode ? 'Sign-in code to copy' : 'Sign-in link to copy'}
          value={value}
          readOnly
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </>
  );
}
