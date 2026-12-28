import React, { useEffect, useState } from 'react';
import { privateFetch } from '../auth';

export default function PrivatePhotoGallery({ photos = [], title = 'Photos' }) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const objectUrls = [];

    async function load() {
      setError('');

      try {
        const result = await Promise.all(
          photos.map(async (photo) => {
            const url = typeof photo === 'string' ? photo : photo?.url;
            if (!url) return null;

            const response = await privateFetch(url);
            if (!response.ok) throw new Error('Image access denied');

            const objectUrl = URL.createObjectURL(await response.blob());
            objectUrls.push(objectUrl);
            return { url: objectUrl, key: photo.id || url };
          })
        );

        if (!cancelled) setItems(result.filter(Boolean));
      } catch (err) {
        if (!cancelled) setError(err.message || 'Could not load private images');
      }
    }

    load();

    return () => {
      cancelled = true;
      objectUrls.forEach(URL.revokeObjectURL);
    };
  }, [photos]);

  if (error) return <p className="mt-3 text-sm text-red-600">{error}</p>;
  if (!items.length) return null;

  return (
    <section className="mt-4">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((item, index) => (
          <img
            key={`${item.key}-${index}`}
            src={item.url}
            alt={`${title} ${index + 1}`}
            className="h-48 w-full rounded-lg border object-cover"
          />
        ))}
      </div>
    </section>
  );
}