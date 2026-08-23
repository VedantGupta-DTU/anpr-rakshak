import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GoogleMap, useJsApiLoader, Polygon } from '@react-google-maps/api';
import { Search, Plus, Minus, LocateFixed, Layers } from 'lucide-react';
import PathRenderer from '../components/PathRenderer';
import { getEntryPath } from '../api';
import GeoJSON from '../assets/dtu_boundary.geojson?url';
import './livemap.css';

const mapContainerStyle = {
  width: '100%',
  height: '100%',
};

const defaultCenter = { lat: 28.7499, lng: 77.1176 };

const options = {
  disableDefaultUI: true,
  zoomControl: false,
  mapTypeControl: false,
  streetViewControl: false,
  fullscreenControl: false,
  maxZoom: 20,
  minZoom: 14,
  restriction: {
    latLngBounds: {
      north: 28.7650,
      south: 28.7350,
      east: 77.1350,
      west: 77.1000,
    },
    strictBounds: false,
  },
  styles: [
    { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
    { featureType: 'transit', elementType: 'labels', stylers: [{ visibility: 'off' }] }
  ]
};

// Define a large bounding box around Delhi rather than the entire globe 
// to prevent Google Maps geometry wrapping errors which throw out the outer mask.
const worldOuterCoords = [
  { lat: 30.0, lng: 76.0 }, // NW
  { lat: 27.0, lng: 76.0 }, // SW
  { lat: 27.0, lng: 78.0 }, // SE
  { lat: 30.0, lng: 78.0 }, // NE
  { lat: 30.0, lng: 76.0 }, // NW
];

export default function LiveMap() {
  const [searchParams] = useSearchParams();
  const entryIdFromUrl = searchParams.get('entryId');

  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
  });

  const [pathData, setPathData] = useState([]);
  const [loadingPath, setLoadingPath] = useState(false);
  const [campusInnerCoords, setCampusInnerCoords] = useState([]);
  const [mapSearch, setMapSearch] = useState('');
  const [mapTypeId, setMapTypeId] = useState('roadmap');

  const mapRef = useRef(null);
  const boundsRef = useRef(null);

  const onLoad = useCallback(function callback(map) {
    mapRef.current = map;
    
    // Load GeoJSON to extract inner boundary for the inverted mask
    fetch(GeoJSON)
      .then(res => res.json())
      .then(data => {
        const feature = data.features[0];
        if (feature && feature.geometry.type === 'Polygon') {
          const coords = feature.geometry.coordinates[0].map(coord => ({
            lat: coord[1],
            lng: coord[0]
          })).reverse(); // Reverse winding order to create a valid hole
          setCampusInnerCoords(coords);
          
          // Fit map to boundary
          const bounds = new window.google.maps.LatLngBounds();
          coords.forEach(coord => bounds.extend(coord));
          boundsRef.current = bounds;
          map.fitBounds(bounds);
        }
      })
      .catch(console.error);
  }, []);

  const onUnmount = useCallback(function callback() {
    mapRef.current = null;
  }, []);

  const fetchPath = async (entryId) => {
    try {
      setLoadingPath(true);
      const res = await getEntryPath(entryId);
      setPathData(res.data.data.path || []);
    } catch (err) {
      console.error(err);
      setPathData([]);
    } finally {
      setLoadingPath(false);
    }
  };

  useEffect(() => {
    if (entryIdFromUrl) {
      fetchPath(entryIdFromUrl);
    }
  }, [entryIdFromUrl]);

  function handleZoomIn() {
    if (!mapRef.current) return;
    mapRef.current.setZoom((mapRef.current.getZoom() || 16) + 1);
  }

  function handleZoomOut() {
    if (!mapRef.current) return;
    mapRef.current.setZoom((mapRef.current.getZoom() || 16) - 1);
  }

  function handleRecenter() {
    if (!mapRef.current) return;
    if (boundsRef.current) {
      mapRef.current.fitBounds(boundsRef.current);
    } else {
      mapRef.current.setCenter(defaultCenter);
      mapRef.current.setZoom(16);
    }
  }

  function handleToggleLayer() {
    if (!mapRef.current) return;
    const next = mapTypeId === 'roadmap' ? 'satellite' : 'roadmap';
    setMapTypeId(next);
    mapRef.current.setMapTypeId(next);
  }

  if (loadError) return <div className="main livemap-page"><div className="livemap-status">Error loading Google Maps</div></div>;
  if (!isLoaded) return <div className="main livemap-page"><div className="livemap-status">Loading Map...</div></div>;

  return (
    <div className="main livemap-page">
      <div className="livemap-map-wrap">
        <GoogleMap
          mapContainerStyle={mapContainerStyle}
          center={defaultCenter}
          zoom={16}
          options={options}
          onLoad={onLoad}
          onUnmount={onUnmount}
        >
          {/* Inverted Mask Polygon */}
          {campusInnerCoords.length > 0 && window.google && (
            <Polygon
              paths={[worldOuterCoords, campusInnerCoords]}
              options={{
                fillColor: '#ffffff',
                fillOpacity: 1, // Completely block
                strokeColor: 'transparent', // No outline
                strokeWeight: 0,
                strokeOpacity: 0,
                clickable: false,
              }}
            />
          )}
          
          {pathData.length > 0 && <PathRenderer path={pathData} mapInstance={mapRef.current} />}
        </GoogleMap>

        {/* Floating search overlay */}
        <div className="livemap-search-wrap">
          <Search size={16} className="livemap-search-icon" />
          <input
            className="livemap-search-input"
            placeholder="Search vehicle ID, owner or plate…"
            value={mapSearch}
            onChange={e => setMapSearch(e.target.value)}
          />
        </div>

        {/* Floating map controls */}
        <div className="livemap-controls">
          <button className="livemap-control-btn" title="Zoom in" onClick={handleZoomIn}>
            <Plus size={16} />
          </button>
          <button className="livemap-control-btn" title="Zoom out" onClick={handleZoomOut}>
            <Minus size={16} />
          </button>
          <button className="livemap-control-btn" title="Recenter on campus" onClick={handleRecenter}>
            <LocateFixed size={16} />
          </button>
          <button
            className={`livemap-control-btn ${mapTypeId === 'satellite' ? 'active' : ''}`}
            title="Toggle satellite view"
            onClick={handleToggleLayer}
          >
            <Layers size={16} />
          </button>
        </div>
      </div>

      <div className="livemap-timeline-wrap">
        <div className="livemap-timeline-card">
          <div className="livemap-timeline-header">
            <h2>Vehicle Sightings Timeline</h2>
            <p>Chronological order of camera detections</p>
          </div>
          <div className="livemap-table-wrap">
            <table className="livemap-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Camera Location</th>
                  <th>Camera ID</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {pathData.map((point, index) => (
                  <tr key={index}>
                    <td>
                      <span className="livemap-order-badge">{index + 1}</span>
                    </td>
                    <td className="livemap-cell-strong">{point.cameraLocation || 'Unknown'}</td>
                    <td className="livemap-cell-mono">{point.cameraId}</td>
                    <td className="livemap-cell-muted">
                      {new Date(point.timestamp).toLocaleString(undefined, {
                        dateStyle: 'medium',
                        timeStyle: 'medium'
                      })}
                    </td>
                  </tr>
                ))}
                {pathData.length === 0 && (
                  <tr>
                    <td colSpan="4" className="livemap-empty">
                      {loadingPath ? 'Loading path data...' : 'No sightings found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
