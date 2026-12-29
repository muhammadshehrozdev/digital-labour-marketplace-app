// Whenever a list of the worker's bookings loads: keep the jobs of these days in this phone (see savedJobs.js).
import { useEffect } from 'react';
import { useAuth } from '../../context/auth';
import { useTaxonomy } from '../../hooks/useTaxonomy';
import { saveJobs } from './savedJobs';

export function useSaveJobs(bookings) {
  const { user } = useAuth();
  const { loaded, skillName } = useTaxonomy();
  useEffect(() => {
    if (bookings && loaded && user) saveJobs(user._id, bookings, skillName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookings, loaded, user?._id]); // skillName is a new function on every render
}
