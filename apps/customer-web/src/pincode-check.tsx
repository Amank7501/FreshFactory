import { pincodeSchema } from '@freshfactory/contracts';
import { Button, messageOf, Notice, TextField, useForm } from '@freshfactory/ui';
import { MapPin } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { choosePincode, usePincode, useServed } from './delivery-place.js';

const schema = z.object({ pincode: pincodeSchema });

export function PincodeCheck({ showTimesLink = true }: { showTimesLink?: boolean }) {
  const pincode = usePincode();
  const served = useServed(pincode);
  const [isChanging, setIsChanging] = useState(false);
  const form = useForm(schema, async (values) => {
    choosePincode(values.pincode);
    setIsChanging(false);
  });

  if (!pincode || isChanging) {
    return (
      <form {...form.formProps} className="flex items-start gap-3">
        <div className="grow">
          <TextField
            label="Your delivery pincode"
            name="pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            autoFocus={isChanging}
            error={form.errors.pincode}
          />
        </div>
        <Button type="submit" className="mt-6.5">
          Check
        </Button>
      </form>
    );
  }
  return (
    <div role="status" className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3">
        <MapPin aria-hidden className="size-5 text-primary" />
        <p className="font-medium">
          {served.isPending && `Checking ${pincode}`}
          {served.data &&
            (served.data.served
              ? `We deliver to ${pincode}`
              : `We do not deliver to ${pincode} yet`)}
        </p>
        <Button variant="ghost" className="px-0" onClick={() => setIsChanging(true)}>
          Change pincode
        </Button>
      </div>
      {served.isError && <Notice kind="error">{messageOf(served.error)}</Notice>}
      {showTimesLink && served.data?.served && (
        <Link to="/delivery-times" className="font-semibold text-primary underline">
          See delivery times
        </Link>
      )}
      {served.data && !served.data.served && (
        <p className="text-muted-foreground">You can still look around, or try another pincode.</p>
      )}
    </div>
  );
}
