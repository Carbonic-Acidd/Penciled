import { useScratchTabs } from '../features/scratch-pad/scratch-tabs';
import { Find } from '../features/search/find';
import { useProfile } from '../lib/use-profile';

export function FindWithNotes() {
  const { tabs } = useScratchTabs(useProfile());
  return <Find notes={tabs} />;
}
