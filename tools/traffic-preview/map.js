// Only the public street layer and traffic control are mounted here.
const map=L.map('map').setView([38.0145,-121.878],13);
map.attributionControl.setPrefix('SR-4 test');
const streetMap=GpsStreetMap.create({L,map,events:window,network:navigator,changed(){}});
streetMap.layer.addTo(map);
function inspectStreetView(show) { show(); }
