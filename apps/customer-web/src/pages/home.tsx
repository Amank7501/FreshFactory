import { Link } from 'react-router';
import { useMe } from '../session.js';

const linkClass =
  'mt-8 inline-flex h-11 items-center rounded-lg bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90';

export function HomePage() {
  const { data: customer } = useMe();
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">
        {customer?.name ? `Hello, ${customer.name}` : 'Farm-sourced dairy, delivered to your home'}
      </h1>
      <p className="mt-3 text-muted-foreground">
        {customer
          ? 'Our shop is not open yet. Save your delivery address now, so ordering is quick when it is.'
          : 'Our shop is not open yet. Sign in to set up your account and delivery address.'}
      </p>
      <Link to={customer ? '/addresses' : '/login'} className={linkClass}>
        {customer ? 'Your addresses' : 'Sign in'}
      </Link>
    </>
  );
}
