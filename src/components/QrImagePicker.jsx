import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export default function QrImagePicker({ label, onDecoded, onFile }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function scanSelectedImage() {
    setError('');

    if (!file) {
      setError('Choose a QR image first.');
      return;
    }

    let bitmap;
    let imageUrl;

    try {
      let imageSource;
      let width;
      let height;

      if ('createImageBitmap' in window) {
        bitmap = await createImageBitmap(file);
        imageSource = bitmap;
        width = bitmap.width;
        height = bitmap.height;
      } else {
        imageUrl = URL.createObjectURL(file);
        const image = new Image();
        imageSource = await new Promise((resolve, reject) => {
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('Could not read the selected image.'));
          image.src = imageUrl;
        });
        width = imageSource.naturalWidth;
        height = imageSource.naturalHeight;
      }

      const scale = Math.min(1, 1600 / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));

      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Could not read the selected image.');

      context.drawImage(imageSource, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(pixels.data, pixels.width, pixels.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (!result?.data) {
        throw new Error('No readable QR code found. Try a clearer image.');
      }

      onDecoded(result.data);
    } catch (scanError) {
      setError(scanError.message || 'Could not scan this QR image.');
    } finally {
      bitmap?.close();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border p-3">
      <label className="block text-sm font-semibold text-gray-700">{label}</label>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          onChange={(event) => {
            const selected = event.target.files?.[0] || null;
            setFile(selected);
            setError('');
            if (selected) onFile?.(selected);
          }}
          className="min-w-0 flex-1 text-sm"
        />

        <button
          type="button"
          onClick={scanSelectedImage}
          disabled={!file}
          className="rounded bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          Scan QR
        </button>
      </div>

      {previewUrl && (
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          className="block text-left"
          aria-label={`Preview ${label}`}
        >
          <img
            src={previewUrl}
            alt={`${label} preview`}
            className="h-24 w-24 rounded border object-cover"
          />
          <span className="text-xs text-indigo-700">Click image to enlarge</span>
        </button>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      {previewOpen && previewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreviewOpen(false)}
        >
          <div className="max-h-full max-w-4xl" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="mb-2 rounded bg-white px-3 py-1 text-sm"
            >
              Close
            </button>
            <img
              src={previewUrl}
              alt={`${label} full preview`}
              className="max-h-[80vh] max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
