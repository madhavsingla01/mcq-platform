import { useEffect, useState } from 'react';
import { SellerCapabilitiesResponse, type SellerCapabilitiesData } from '../../../../../contracts/v1/seller';
import api from '../../api/axios';

export function useSellerCapabilities(refresh = 0) {
  const [capabilities, setCapabilities] = useState<SellerCapabilitiesData | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError(''); setCapabilities(null);
    void api.get<unknown>('/marketplace/seller/capabilities', { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setCapabilities(SellerCapabilitiesResponse.parse(response.data).data);
    }).catch(() => { if (!controller.signal.aborted) setError('Seller permissions could not be checked. Refresh before creating or submitting a listing.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh, revision]);
  return { capabilities, loading, error, reload: () => setRevision(value => value + 1) };
}
