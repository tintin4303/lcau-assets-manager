import { redirect } from 'next/navigation';

export default function LegacyHoldersRedirect() {
  redirect('/lcvp/accounts');
}
