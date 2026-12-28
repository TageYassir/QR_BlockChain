import { useState } from 'react';

export default function ImageUploader({ value = [], onChange }) {
  const [preview, setPreview] = useState('');
  // editing/pinning removed per UX request

  function handleFiles(e) {
    const files = Array.from(e.target.files || []);
    const newItems = files.map((f) => ({ file: f, preview: URL.createObjectURL(f), pins: [], type: guessType(f.name) }));
    onChange([...(value || []), ...newItems]);
    e.target.value = null;
  }

  function guessType(name='') {
    const n = name.toLowerCase();
    if (n.includes('id') || n.includes('licence') || n.includes('passport')) return 'id';
    if (n.includes('paper') || n.includes('note') || n.includes('doc')) return 'document';
    if (n.includes('car') || n.includes('plate')) return 'vehicle';
    return 'unknown';
  }

  function updateItem(i, changes) {
    const next = [...value];
    next[i] = { ...next[i], ...changes };
    onChange(next);
  }

  function removeItem(i) {
    const next = [...value];
    // revoke preview url if provided
    if (next[i].preview) URL.revokeObjectURL(next[i].preview);
    next.splice(i, 1);
    onChange(next);
  }

  return (
    <div className="space-y-2">
      <input type="file" accept="image/*" multiple onChange={handleFiles} className="block"/>
      <div className="grid grid-cols-3 gap-2 mt-2">
        {(value || []).map((it, i) => (
          <div key={i} className="relative border rounded overflow-hidden">
            <img
              src={it.preview || it.url}
              alt={`photo-${i}`}
              onClick={() => setPreview(it.preview || it.url)}
              className="h-28 w-full cursor-zoom-in object-cover"
            />
            <div className="absolute top-1 right-1 flex space-x-1">
              <button type="button" onClick={() => removeItem(i)} className="bg-white px-2 py-1 rounded text-xs">Remove</button>
            </div>

            <div className="p-1 text-xs text-slate-600">
              Pins: {(it.pins || []).length}
            </div>
          </div>
        ))}
      </div>

      {/* Image editing/annotating removed */}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreview('')}
        >
          <div className="max-h-full max-w-4xl" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreview('')}
              className="mb-2 rounded bg-white px-3 py-1 text-sm"
            >
              Close
            </button>
            <img
              src={preview}
              alt="Full-size upload preview"
              className="max-h-[80vh] max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}