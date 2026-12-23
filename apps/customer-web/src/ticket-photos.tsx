import { ticketSchema, type Ticket } from '@freshfactory/contracts';
import { apiSend, messageOf, Notice } from '@freshfactory/ui';
import { useState, type ChangeEvent } from 'react';

async function uploadPhoto(ticketId: string, file: File): Promise<Ticket> {
  const body = new FormData();
  body.set('file', file);
  return ticketSchema.parse(await apiSend('POST', `/tickets/${ticketId}/photos`, body));
}

export function TicketPhotos({
  ticket,
  maxPhotoMb,
  onChange,
}: {
  ticket: Ticket;
  maxPhotoMb: number;
  onChange: (next: Ticket) => void;
}) {
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    setIsSending(true);
    try {
      onChange(await uploadPhoto(ticket.id, file));
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setIsSending(false);
      input.value = '';
    }
  };
  if (ticket.photos.length === 0 && !ticket.canAddPhoto) return null;
  return (
    <section className="mt-8" aria-labelledby="photos-heading">
      <h2 id="photos-heading" className="font-semibold">
        Photos
      </h2>
      {ticket.photos.length > 0 && (
        <ul className="mt-2 grid grid-cols-3 gap-2">
          {ticket.photos.map((photo, index) => (
            <li key={photo.id}>
              <img
                src={`/api/v1/tickets/${ticket.id}/photos/${photo.id}`}
                alt={`Your photo ${index + 1}`}
                width={photo.width}
                height={photo.height}
                className="aspect-square w-full rounded-lg object-cover"
              />
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="mt-3">
          <Notice kind="error">{error}</Notice>
        </div>
      )}
      {ticket.canAddPhoto && (
        <label className="mt-3 block text-sm">
          <span className="font-medium">{isSending ? 'Sending the photo' : 'Add a photo'}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={isSending}
            onChange={(event) => void add(event)}
            className="mt-1 block w-full py-2"
          />
          <span className="text-muted-foreground">
            Only you and our support team can see it. Up to {maxPhotoMb} MB.
          </span>
        </label>
      )}
    </section>
  );
}
