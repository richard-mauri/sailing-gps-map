importScripts('assets/vendor/workbox-7.4.0/workbox-sw.js');

workbox.setConfig({
  debug: false,
  modulePathPrefix: 'assets/vendor/workbox-7.4.0/'
});

workbox.precaching.precacheAndRoute([
  {url: 'index.html', revision: '12.20.26.1'},
  {url: 'manifest.json', revision: '02.19.25.1'},
  {url: 'assets/js/tracking-diagnostics.js', revision: '11.29.26.2'},
  {url: 'assets/js/app.js', revision: '12.21.26.1'},
  {url: 'assets/js/street-directions.js', revision: '12.19.26.1'},
  {url: 'assets/js/stadia.js', revision: '12.19.26.2'},
  {url: 'assets/js/street-search.js', revision: '12.19.26.1'},
  {url: 'assets/js/street-search-ui.js', revision: '12.20.26.3'},
  {url: 'assets/js/traffic.js', revision: '12.21.26.1'},
  {url: 'assets/js/traffic-roads.json', revision: '12.20.26.3'},
  {url: 'assets/js/traffic-archive.json', revision: '12.20.26.3'},
  {url: 'assets/js/street-map.js', revision: '11.26.26.2'},
  {url: 'guide.html', revision: '12.21.26.1'},
  {url: 'assets/js/navigation-library.js', revision: '11.30.26.9'},
  {url: 'assets/js/map-library.js', revision: '11.24.26.3'},
  {url: 'assets/js/waypoints.js', revision: '11.27.26.24'},
  {url: 'assets/js/waypoints-ui.js', revision: '11.27.26.36'},
  {url: 'assets/js/online-waypoints.js', revision: '11.28.26.8'},
  {url: 'assets/js/online-waypoints-ui.js', revision: '12.19.26.1'},
  {url: 'assets/css/app.css', revision: '12.20.26.7'},
  {url: 'assets/img/32.png', revision: '11.15.23.1'},
  {url: 'assets/img/87.png', revision: '11.15.23.1'},
  {url: 'assets/img/180.png', revision: '11.15.23.1'},
  {url: 'assets/img/1024.png', revision: '11.15.23.1'},
  {url: 'assets/img/maskable-icon.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/icomoon-v1.0/style.css', revision: '11.15.23.1'},
  {url: 'assets/vendor/icomoon-v1.0/fonts/icomoon.ttf', revision: '11.15.23.1'},
  {url: 'assets/vendor/icomoon-v1.0/fonts/icomoon.woff', revision: '11.15.23.1'},
  {url: 'assets/vendor/localForage-1.10.0/localforage.min.js', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/images/layers.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/images/layers-2x.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/images/marker-icon.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/images/marker-icon-2x.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/images/marker-shadow.png', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/leaflet.css', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-1.9.4/leaflet.js', revision: '11.15.23.1'},
  {url: 'assets/vendor/leaflet-rotate-0.3.0/leaflet-rotate.umd.min.js', revision: '0.3.0'},
  {url: 'assets/vendor/leaflet-locatecontrol-0.90.0/L.Control.Locate.min.css', revision: '07.23.26.1'},
  {url: 'assets/vendor/leaflet-locatecontrol-0.90.0/L.Control.Locate.min.js', revision: '07.23.26.1'},
  {url: 'assets/vendor/pmtiles-4.4.1/pmtiles.js', revision: '07.23.26.1'},
  {url: 'assets/vendor/pmtiles-4.4.1/pmtiles.js.map', revision: '07.23.26.1'},
  {url: 'assets/vendor/sweetalert2-11.26.25/sweetalert2.all.min.js', revision: '07.23.26.2'}
], {
  ignoreURLParametersMatching: [/.*/]
});