/**
 * Map: Leaflet init, markers
 */
import { state, setState } from './state.js';

export function initMap() {
    const mapEl = document.getElementById('map');
    if (!mapEl) return;
    const L = window.L;
    if (!L) { console.warn('Leaflet (L) not loaded'); return; }
    try {
        const m = L.map('map', { zoomControl: false }).setView([state.location.lat, state.location.lng], 13);
        setState({ map: m });
        L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
            maxZoom: 19
        }).addTo(m);
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (p) => {
                    setState({ location: { lat: p.coords.latitude, lng: p.coords.longitude } });
                    if (state.map) state.map.setView([state.location.lat, state.location.lng], 14);
                },
                () => {},
                { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
            );
        }
        setTimeout(() => state.map?.invalidateSize?.(), 100);
    } catch (e) { console.error('initMap error:', e); }
}

export function updateMarkers(filteredPosts) {
    if (!state.map) return;
    const L = window.L;
    if (!L) return;
    (state.markers || []).forEach(m => m.remove());
    const newMarkers = [];
    (filteredPosts || []).forEach((p, idx) => {
        const initial = ((p.author_name || '?').trim()[0] || '?').toUpperCase();
        const rot = -45 + (idx % 5) * 12;
        const isFree = p.type === 'free';
        const pinEl = document.createElement('div');
        pinEl.className = 'map-pin-initial' + (isFree ? ' free' : '');
        pinEl.style.transform = 'rotate(' + rot + 'deg)';
        pinEl.textContent = initial;
        const m = L.marker([p.lat || state.location.lat, p.lng || state.location.lng], {
            icon: L.divIcon({ html: pinEl.outerHTML, className: 'map-pin-initial-wrap', iconSize: [36, 36], iconAnchor: [18, 18] })
        }).addTo(state.map);
        m.on('click', () => window.panToMap(p.lat, p.lng));
        const popupEl = document.createElement('div');
        const b = document.createElement('b');
        b.textContent = p.title || 'Plan';
        popupEl.appendChild(b);
        popupEl.appendChild(document.createElement('br'));
        popupEl.appendChild(document.createTextNode(p.location_name || ''));
        m.bindPopup(popupEl);
        newMarkers.push(m);
    });
    setState({ markers: newMarkers });
}
