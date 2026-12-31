import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Crosshair,
  Building2,
  PhoneCall,
  Navigation,
  ExternalLink,
  Search,
  AlertTriangle,
  Loader2,
  Radio,
  HeartPulse,
  Plus,
  Trash2,
} from 'lucide-react';
import type { HospitalResult, PinnedAed, UserLocation } from '../types/emergency';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
const ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number | string })?.status;
  return (
    status === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('429')
  );
}

function triggerQuotaBanner() {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
}

function computeStraightDistanceMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function formatDistance(meters?: number): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatEta(millis?: number): string {
  if (typeof millis !== 'number' || !Number.isFinite(millis)) return '';
  const mins = Math.max(1, Math.round(millis / 60000));
  return `${mins} min drive`;
}

interface HospitalMapPanelProps {
  languageCode: string;
  labels: {
    hospitalsTitle: string;
    signalHospital: string;
    preparingSignal: string;
    autoCompileLabel: string;
    setAddress: string;
    nearestHospital: string;
    directions: string;
    nearbyHospitals: string;
    addressPlaceholder: string;
  };
  location: UserLocation | null;
  locationLoading: boolean;
  locationError: string | null;
  onRequestGps: () => void;
  onManualLocationSelect: (loc: UserLocation) => void;
  hospitals: HospitalResult[];
  onHospitalsLoaded: (list: HospitalResult[]) => void;
  selectedHospital: HospitalResult | null;
  onSelectHospital: (hospital: HospitalResult) => void;
  onUpdateHospitalDetails: (id: string, details: Partial<HospitalResult>) => void;
  onSignalHospital: () => void;
  dispatchSending: boolean;
  autoSignalEnabled: boolean;
  onToggleAutoSignal: (val: boolean) => void;
  pinnedAeds?: PinnedAed[];
  onAddPinnedAed?: (aed: PinnedAed) => void;
  onDeletePinnedAed?: (id: string) => void;
  initialFinderMode?: 'hospitals' | 'aed';
  expanded?: boolean;
}

export function HospitalMapPanel(props: HospitalMapPanelProps) {
  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900">
              Google Maps Key Not Configured
            </h3>
            <p className="text-xs leading-relaxed text-slate-600">
              Live hospital mapping requires the Google Maps API key. You can still share your GPS coordinates and trigger a 911 handoff packet below.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={props.onRequestGps}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            <Crosshair className="h-4 w-4" />
            <span>Update GPS</span>
          </button>
          <button
            type="button"
            onClick={props.onSignalHospital}
            disabled={!props.location || props.dispatchSending}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            <Radio className="h-4 w-4" />
            <span>Prepare Dispatch Packet</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <APIProvider apiKey={MAPS_API_KEY} language={props.languageCode}>
      <HospitalMapInner {...props} />
    </APIProvider>
  );
}

function HospitalMapInner({
  languageCode,
  labels,
  location,
  locationLoading,
  locationError,
  onRequestGps,
  onManualLocationSelect,
  hospitals,
  onHospitalsLoaded,
  selectedHospital,
  onSelectHospital,
  onUpdateHospitalDetails,
  onSignalHospital,
  dispatchSending,
  autoSignalEnabled,
  onToggleAutoSignal,
  pinnedAeds = [],
  onAddPinnedAed,
  onDeletePinnedAed,
  initialFinderMode = 'hospitals',
  expanded = false,
}: HospitalMapPanelProps) {
  const [finderMode, setFinderMode] = useState<'hospitals' | 'aed'>(initialFinderMode);
  const [aedPlaces, setAedPlaces] = useState<HospitalResult[]>([]);
  const [searchingAed, setSearchingAed] = useState(false);
  const [aedError, setAedError] = useState<string | null>(null);
  const [showPinForm, setShowPinForm] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinNote, setPinNote] = useState('');

  useEffect(() => {
    setFinderMode(initialFinderMode);
  }, [initialFinderMode]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchingHospitals, setSearchingHospitals] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const [addressQuery, setAddressQuery] = useState('');
  const [suggestions, setSuggestions] = useState<
    Array<{ placeId: string; text: string; placePrediction: google.maps.places.PlacePrediction }>
  >([]);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [showAddressSearch, setShowAddressSearch] = useState(false);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastAddressKeyRef = useRef<string>('');
  const placesLib = useMapsLibrary('places');

  const onHospitalsLoadedRef = useRef(onHospitalsLoaded);
  const onSelectHospitalRef = useRef(onSelectHospital);
  const onUpdateHospitalDetailsRef = useRef(onUpdateHospitalDetails);

  useEffect(() => {
    onHospitalsLoadedRef.current = onHospitalsLoaded;
    onSelectHospitalRef.current = onSelectHospital;
    onUpdateHospitalDetailsRef.current = onUpdateHospitalDetails;
  });

  // Debounced Places API (New) autocomplete for manual location lookup
  useEffect(() => {
    const trimmed = addressQuery.trim();
    if (!placesLib || !showAddressSearch || trimmed.length < 3) {
      setSuggestions([]);
      return;
    }
    if (lastAddressKeyRef.current === trimmed) return;

    const timer = window.setTimeout(async () => {
      setSearchingAddress(true);
      try {
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const { suggestions: raw } =
          await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
            input: trimmed,
            sessionToken: sessionTokenRef.current,
          });
        lastAddressKeyRef.current = trimmed;
        const mapped = (raw ?? [])
          .filter((s) => s.placePrediction)
          .slice(0, 5)
          .map((s) => ({
            placeId: s.placePrediction!.placeId,
            text: s.placePrediction!.text?.text || '',
            placePrediction: s.placePrediction!,
          }));
        setSuggestions(mapped);
      } catch (err) {
        lastAddressKeyRef.current = trimmed;
        if (isQuotaError(err)) {
          triggerQuotaBanner();
        }
        console.error('Autocomplete error:', err);
        setSuggestions([]);
      } finally {
        setSearchingAddress(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [addressQuery, placesLib, showAddressSearch]);

  const handleSelectSuggestion = async (item: {
    placeId: string;
    text: string;
    placePrediction: google.maps.places.PlacePrediction;
  }) => {
    try {
      const place = item.placePrediction.toPlace();
      await place.fetchFields({ fields: ['location', 'formattedAddress', 'displayName'] });
      sessionTokenRef.current = null;
      if (place.location) {
        onManualLocationSelect({
          lat: place.location.lat(),
          lng: place.location.lng(),
          address: place.formattedAddress || item.text,
          source: 'manual',
          updatedAt: new Date().toISOString(),
        });
        setShowAddressSearch(false);
        setAddressQuery('');
        setSuggestions([]);
      }
    } catch (err) {
      if (isQuotaError(err)) triggerQuotaBanner();
      console.error('Place details fetch error:', err);
    }
  };

  // On-demand phone & hours lookup when selecting a hospital
  const fetchedDetailsRef = useRef<Record<string, boolean>>({});
  const handlePickHospital = useCallback(
    (hospital: HospitalResult) => {
      onSelectHospitalRef.current(hospital);
      if (!placesLib || fetchedDetailsRef.current[hospital.id]) return;
      fetchedDetailsRef.current[hospital.id] = true;

      const place = new placesLib.Place({ id: hospital.id });
      place
        .fetchFields({
          fields: ['nationalPhoneNumber', 'internationalPhoneNumber', 'regularOpeningHours'],
        })
        .then(({ place: detailed }) => {
          const phone =
            detailed.nationalPhoneNumber || detailed.internationalPhoneNumber || undefined;
          onUpdateHospitalDetailsRef.current(hospital.id, { phone });
        })
        .catch((err: unknown) => {
          if (isQuotaError(err)) triggerQuotaBanner();
          console.error('Hospital details fetch error:', err);
        });
    },
    [placesLib]
  );

  // Use primitive coordinate key to prevent searchNearby loops
  const searchKey = location
    ? `${location.lat.toFixed(3)},${location.lng.toFixed(3)}`
    : '';
  const lastSearchKeyRef = useRef<string | null>(null);
  const inFlightSearchRef = useRef<{
    key: string;
    promise: Promise<{ places: google.maps.places.Place[] }>;
  } | null>(null);

  useEffect(() => {
    if (!placesLib || !searchKey || !location) return;
    if (lastSearchKeyRef.current === searchKey) return;

    let cancelled = false;
    let activePromise: Promise<{ places: google.maps.places.Place[] }>;

    if (inFlightSearchRef.current?.key === searchKey) {
      activePromise = inFlightSearchRef.current.promise;
    } else {
      setSearchingHospitals(true);
      setSearchError(null);
      const center = { lat: location.lat, lng: location.lng };
      activePromise = placesLib.Place.searchNearby({
        fields: [
          'id',
          'displayName',
          'location',
          'formattedAddress',
          'businessStatus',
          'googleMapsURI',
        ],
        locationRestriction: {
          center,
          radius: 25000,
        },
        includedPrimaryTypes: ['hospital'],
        maxResultCount: 8,
        rankPreference: placesLib.SearchNearbyRankPreference.DISTANCE,
        language: languageCode,
        internalUsageAttributionIds: [ATTRIBUTION_ID],
      });
      inFlightSearchRef.current = { key: searchKey, promise: activePromise };
    }

    activePromise
      .then(({ places }) => {
        if (cancelled) return;
        if (inFlightSearchRef.current?.key === searchKey) {
          inFlightSearchRef.current = null;
        }
        lastSearchKeyRef.current = searchKey;
        setSearchingHospitals(false);

        const mapped: HospitalResult[] = (places ?? [])
          .filter((p) => p.location && p.id)
          .map((p) => {
            const pLat = p.location!.lat();
            const pLng = p.location!.lng();
            return {
              id: p.id,
              name: p.displayName || 'Hospital',
              address: p.formattedAddress || 'Address unavailable',
              lat: pLat,
              lng: pLng,
              distanceMeters: computeStraightDistanceMeters(
                location.lat,
                location.lng,
                pLat,
                pLng
              ),
              businessStatus: p.businessStatus || undefined,
              googleMapsUri: p.googleMapsURI || undefined,
            };
          })
          .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));

        onHospitalsLoadedRef.current(mapped);
        if (mapped.length > 0) {
          handlePickHospital(mapped[0]);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightSearchRef.current?.key === searchKey) {
          inFlightSearchRef.current = null;
        }
        lastSearchKeyRef.current = searchKey;
        setSearchingHospitals(false);
        if (isQuotaError(err)) {
          triggerQuotaBanner();
          setSearchError('Google Maps quota reached. Unable to fetch nearby hospitals right now.');
        } else {
          setSearchError('Unable to load nearby hospitals. Call 911 directly for immediate EMS routing.');
        }
        console.error('searchNearby hospitals error:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, searchKey, location?.lat, location?.lng, handlePickHospital]);

  // Search nearby AED / emergency support sites using Places API (New) searchByText when toggled
  const lastAedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (finderMode !== 'aed' || !placesLib || !searchKey || !location) return;
    if (lastAedKeyRef.current === searchKey) return;

    let cancelled = false;
    setSearchingAed(true);
    setAedError(null);

    placesLib.Place.searchByText({
      textQuery: 'AED defibrillator fire station urgent care',
      fields: ['id', 'displayName', 'location', 'formattedAddress', 'googleMapsURI'],
      locationBias: {
        center: { lat: location.lat, lng: location.lng },
        radius: 8000,
      },
      maxResultCount: 8,
      language: languageCode,
      internalUsageAttributionIds: [ATTRIBUTION_ID],
    })
      .then(({ places }) => {
        if (cancelled) return;
        lastAedKeyRef.current = searchKey;
        setSearchingAed(false);
        const mapped: HospitalResult[] = (places ?? [])
          .filter((p) => p.location && p.id)
          .map((p) => {
            const pLat = p.location!.lat();
            const pLng = p.location!.lng();
            return {
              id: p.id,
              name: p.displayName || 'AED / Emergency Support',
              address: p.formattedAddress || 'Address unavailable',
              lat: pLat,
              lng: pLng,
              distanceMeters: computeStraightDistanceMeters(
                location.lat,
                location.lng,
                pLat,
                pLng
              ),
              googleMapsUri: p.googleMapsURI || undefined,
            };
          })
          .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
        setAedPlaces(mapped);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastAedKeyRef.current = searchKey;
        setSearchingAed(false);
        if (isQuotaError(err)) {
          triggerQuotaBanner();
          setAedError('Google Maps quota reached. Showing your saved local AED pins below.');
        } else {
          setAedError('Unable to fetch nearby public locations right now. Showing saved local AED pins.');
        }
        console.error('searchByText AED error:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [finderMode, placesLib, searchKey, location?.lat, location?.lng, languageCode]);

  const handleSavePin = () => {
    if (!pinLabel.trim() || !onAddPinnedAed) return;
    onAddPinnedAed({
      id: `aed-${Date.now()}`,
      label: pinLabel.trim(),
      accessNote: pinNote.trim(),
      lat: location?.lat,
      lng: location?.lng,
      address: location?.address,
      createdAt: new Date().toISOString(),
    });
    setPinLabel('');
    setPinNote('');
    setShowPinForm(false);
  };

  const mapCenter = location
    ? { lat: location.lat, lng: location.lng }
    : { lat: 37.7749, lng: -122.4194 };

  return (
    <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {/* Header & Location Control */}
      <div className="space-y-3 border-b border-slate-100 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {labels.hospitalsTitle}
              </h2>
              <p className="text-xs text-slate-500">
                {location
                  ? `${location.source === 'gps' ? 'GPS' : 'Manual'}${
                      location.accuracyMeters ? ` · ±${Math.round(location.accuracyMeters)}m` : ''
                    }`
                  : locationLoading
                  ? 'GPS...'
                  : 'Waiting for GPS'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowAddressSearch((s) => !s)}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              aria-label={labels.setAddress}
            >
              <Search className="h-3.5 w-3.5" />
              <span>{labels.setAddress}</span>
            </button>
            <button
              type="button"
              onClick={onRequestGps}
              disabled={locationLoading}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              aria-label="Refresh GPS location"
              title="Refresh GPS location"
            >
              {locationLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Crosshair className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {location && (
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
            <p className="font-medium text-slate-800">{location.address || 'Coordinates locked'}</p>
            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
              {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
            </p>
          </div>
        )}

        {locationError && !location && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>{locationError}</span>
          </div>
        )}

        {showAddressSearch && (
          <div className="relative space-y-1.5">
            <input
              type="text"
              value={addressQuery}
              onChange={(e) => setAddressQuery(e.target.value)}
              placeholder={labels.addressPlaceholder}
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none"
            />
            {searchingAddress && (
              <p className="text-[11px] text-slate-500">Searching addresses...</p>
            )}
            {suggestions.length > 0 && (
              <ul className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                {suggestions.map((s) => (
                  <li key={s.placeId}>
                    <button
                      type="button"
                      onClick={() => void handleSelectSuggestion(s)}
                      className="w-full px-3 py-2.5 text-left text-xs text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                    >
                      {s.text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Finder Mode Toggle: Hospitals vs AED & Emergency Support */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setFinderMode('hospitals')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors ${
              finderMode === 'hospitals'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hospitals
          </button>
          <button
            type="button"
            onClick={() => setFinderMode('aed')}
            className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
              finderMode === 'aed'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <HeartPulse className="h-3.5 w-3.5" />
            <span>AED &amp; Support</span>
          </button>
        </div>
      </div>

      {/* Explicit-height Map viewport (CF2) */}
      <div className={`relative w-full bg-slate-100 ${expanded ? 'h-[440px]' : 'h-64 sm:h-72'}`}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={mapCenter}
          center={mapCenter}
          defaultZoom={13}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          internalUsageAttributionIds={[ATTRIBUTION_ID]}
        >
          {location && (
            <AdvancedMarker position={{ lat: location.lat, lng: location.lng }} title="Your location">
              <Pin background="#0F172A" glyphColor="#FFFFFF" borderColor="#FFFFFF" />
            </AdvancedMarker>
          )}

          {finderMode === 'hospitals' &&
            hospitals.map((h) => {
              const isSelected = selectedHospital?.id === h.id;
              return (
                <AdvancedMarker
                  key={h.id}
                  position={{ lat: h.lat, lng: h.lng }}
                  title={h.name}
                  onClick={() => handlePickHospital(h)}
                >
                  <Pin
                    background={isSelected ? '#DC2626' : '#FFFFFF'}
                    glyphColor={isSelected ? '#FFFFFF' : '#DC2626'}
                    borderColor="#DC2626"
                    scale={isSelected ? 1.15 : 0.95}
                  />
                </AdvancedMarker>
              );
            })}

          {finderMode === 'aed' &&
            aedPlaces.map((a) => (
              <AdvancedMarker key={a.id} position={{ lat: a.lat, lng: a.lng }} title={a.name}>
                <Pin background="#047857" glyphColor="#FFFFFF" borderColor="#FFFFFF" scale={0.95} />
              </AdvancedMarker>
            ))}

          {finderMode === 'aed' &&
            pinnedAeds
              .filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number')
              .map((p) => (
                <AdvancedMarker
                  key={p.id}
                  position={{ lat: p.lat!, lng: p.lng! }}
                  title={`Saved AED: ${p.label}`}
                >
                  <Pin background="#0F172A" glyphColor="#34D399" borderColor="#34D399" scale={1.05} />
                </AdvancedMarker>
              ))}

          {finderMode === 'hospitals' && location && selectedHospital && (
            <HospitalRouteLayer
              origin={location}
              destination={selectedHospital}
              onLoadingChange={setRouteLoading}
              onError={setRouteError}
              onRouteMetrics={(distanceMeters, durationMillis) => {
                onUpdateHospitalDetailsRef.current(selectedHospital.id, {
                  distanceMeters,
                  durationMillis,
                });
              }}
            />
          )}
        </GoogleMap>
      </div>

      {/* Selected Hospital & Dispatch Controls */}
      <div className="space-y-4 p-5">
        {searchError && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>{searchError}</span>
          </div>
        )}

        {searchingHospitals && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-500" />
            <span>Finding nearest emergency hospitals...</span>
          </div>
        )}

        {selectedHospital && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-red-700">{labels.nearestHospital}</p>
                <h3 className="truncate text-sm font-bold text-slate-900">
                  {selectedHospital.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">{selectedHospital.address}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 tabular-nums">
              <span className="font-semibold text-slate-900">
                {formatDistance(selectedHospital.distanceMeters)}
              </span>
              {selectedHospital.durationMillis && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatEta(selectedHospital.durationMillis)}</span>
                </>
              )}
              {routeLoading && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Updating…</span>
                </>
              )}
            </div>

            {routeError && (
              <p className="text-[11px] text-amber-800">{routeError}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {selectedHospital.phone && (
                <a
                  href={`tel:${selectedHospital.phone.replace(/[^\d+]/g, '')}`}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  <span>{selectedHospital.phone}</span>
                </a>
              )}
              <a
                href={
                  selectedHospital.googleMapsUri ||
                  `https://www.google.com/maps/dir/?api=1&destination=${selectedHospital.lat},${selectedHospital.lng}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Navigation className="h-3.5 w-3.5" />
                <span>{labels.directions}</span>
                <ExternalLink className="h-3 w-3 text-slate-400" />
              </a>
            </div>
          </div>
        )}

        {/* Primary Signal Hospital Action */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onSignalHospital}
            disabled={!location || dispatchSending}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {dispatchSending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Radio className="h-4 w-4" />
            )}
            <span>
              {dispatchSending ? labels.preparingSignal : labels.signalHospital}
            </span>
          </button>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600">
            <span>{labels.autoCompileLabel}</span>
            <input
              type="checkbox"
              checked={autoSignalEnabled}
              onChange={(e) => onToggleAutoSignal(e.target.checked)}
              className="h-4 w-4 accent-red-600"
            />
          </label>
        </div>

        {/* Hospital or AED list */}
        {finderMode === 'aed' ? (
          <div className="space-y-4 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">
                Saved Local AEDs ({pinnedAeds.length})
              </p>
              {onAddPinnedAed && (
                <button
                  type="button"
                  onClick={() => setShowPinForm((v) => !v)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Pin AED Here</span>
                </button>
              )}
            </div>

            {showPinForm && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                <input
                  type="text"
                  value={pinLabel}
                  onChange={(e) => setPinLabel(e.target.value)}
                  placeholder="Label (e.g., Lobby elevator wall, Gym desk)"
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                />
                <input
                  type="text"
                  value={pinNote}
                  onChange={(e) => setPinNote(e.target.value)}
                  placeholder="Access note (e.g., Code 1234, open 24/7)"
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPinForm(false)}
                    className="min-h-[34px] rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePin}
                    className="min-h-[34px] rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    Save Offline Pin
                  </button>
                </div>
              </div>
            )}

            {pinnedAeds.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                No household or workplace AEDs saved yet. Pin known units so they remain visible with zero internet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {pinnedAeds.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{p.label}</p>
                      {p.accessNote && <p className="text-slate-600">{p.accessNote}</p>}
                      {p.address && <p className="truncate text-[11px] text-slate-400">{p.address}</p>}
                    </div>
                    {onDeletePinnedAed && (
                      <button
                        type="button"
                        onClick={() => onDeletePinnedAed(p.id)}
                        aria-label="Remove pinned AED"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <p className="text-xs font-semibold text-slate-700">
                Nearby AEDs &amp; Emergency Support
              </p>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Public AED availability varies by venue—this lookup shows indexed defibrillators, fire stations, and urgent care sites. Always confirm physical access.
              </p>
              {searchingAed && (
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Searching nearby sites...</span>
                </div>
              )}
              {aedError && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {aedError}
                </p>
              )}
              {aedPlaces.length > 0 && (
                <ul className={`divide-y divide-slate-100 ${expanded ? '' : 'max-h-44 overflow-y-auto'}`}>
                  {aedPlaces.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{a.name}</p>
                        <p className="truncate text-[11px] text-slate-500">{a.address}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                          {formatDistance(a.distanceMeters)}
                        </span>
                        <a
                          href={
                            a.googleMapsUri ||
                            `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-md border border-slate-200 p-1 text-slate-600 hover:bg-slate-50"
                          aria-label={`Directions to ${a.name}`}
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          hospitals.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <p className="mb-2 text-xs font-semibold text-slate-700">
                {labels.nearbyHospitals} ({hospitals.length})
              </p>
              <ul className={`divide-y divide-slate-100 ${expanded ? '' : 'max-h-48 overflow-y-auto'}`}>
                {hospitals.map((h) => {
                  const isSelected = selectedHospital?.id === h.id;
                  return (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => handlePickHospital(h)}
                        className={`flex w-full items-start justify-between gap-3 py-2.5 text-left transition-colors ${
                          isSelected ? 'bg-red-50/60 px-2 rounded-lg' : 'hover:bg-slate-50 px-2 rounded-lg'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-900">{h.name}</p>
                          <p className="truncate text-[11px] text-slate-500">{h.address}</p>
                        </div>
                        <div className="shrink-0 text-right font-mono text-[11px] text-slate-600 tabular-nums">
                          <p>{formatDistance(h.distanceMeters)}</p>
                          {h.durationMillis && (
                            <p className="text-slate-400">{Math.max(1, Math.round(h.durationMillis / 60000))}m</p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        )}
      </div>
    </section>
  );
}

interface HospitalRouteLayerProps {
  origin: UserLocation;
  destination: HospitalResult;
  onLoadingChange: (loading: boolean) => void;
  onError: (msg: string | null) => void;
  onRouteMetrics: (distanceMeters: number, durationMillis: number) => void;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

function HospitalRouteLayer({
  origin,
  destination,
  onLoadingChange,
  onError,
  onRouteMetrics,
}: HospitalRouteLayerProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const callbacksRef = useRef({ onLoadingChange, onError, onRouteMetrics });

  useEffect(() => {
    callbacksRef.current = { onLoadingChange, onError, onRouteMetrics };
  });

  const originKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
  const destKey = `${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}`;

  useEffect(() => {
    if (!routesLib || !map || !originKey || !destKey) return;

    const requestKey = `${originKey}->${destKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      callbacksRef.current.onError(null);
      callbacksRef.current.onLoadingChange(true);

      const [oLat, oLng] = originKey.split(',').map(Number);
      const [dLat, dLng] = destKey.split(',').map(Number);

      activePromise = routesLib.Route.computeRoutes({
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        callbacksRef.current.onLoadingChange(false);

        const primaryRoute = routes?.[0];
        if (!primaryRoute) {
          callbacksRef.current.onError('No driving route found.');
          return;
        }

        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#DC2626',
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 48);
        }

        if (
          typeof primaryRoute.distanceMeters === 'number' &&
          typeof primaryRoute.durationMillis === 'number'
        ) {
          callbacksRef.current.onRouteMetrics(
            primaryRoute.distanceMeters,
            primaryRoute.durationMillis
          );
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        callbacksRef.current.onLoadingChange(false);
        if (isQuotaError(err)) {
          triggerQuotaBanner();
          callbacksRef.current.onError('Routing quota reached.');
        } else {
          callbacksRef.current.onError('Unable to draw live driving route.');
        }
        console.error('Route.computeRoutes error:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}
