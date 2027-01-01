/* Race track lookup for betslip text. window.slipTrack(text, {code, country}) ->
   {track, country, codes, code, sure} or null. Codes: 'horses', 'dogs', 'trots'.
   DATA: country -> code letters -> names. g horses, h trots, d dogs; a CAPITAL letter is a code that has
   stopped there (used only when a hint asks for it, or when nothing else is run there).
   "Name=alias=alias". "~Name" = minor namesake: only chosen when a hint points to it. Checked Jan 2027. */
(function () {
'use strict';
var DATA = {
AU: {
g: 'Alexandra|Alice Springs=Pioneer Park|Alpha|Aramac|Ardlethan|Ascot|Atherton|Augathella|Avoca|Adaminaby|Adelaide River|Bairnsdale|Balaklava|Ballina|Balnarring|Balranald|Barcaldine|Barraba|Beaudesert|Beaumont=Newcastle Beaumont=Beaumont Newcastle|Bedgerabong=Bedgerebong|Bedourie|Bell|Belmont=Belmont Park|Benalla|Berrigan|Betoota|Bingara|Binnaway|Birdsville|Blackall|Bluff|Bombala|Bong Bong|Boorowa|Bordertown|Boulia|Bourke=Back O Bourke|Bowen|Bowraville|Braidwood|Brewarrina|Broome|Brunette Downs|Buchan|Bundarra|Burrandowan|Burrumbeet|Calliope|Camperdown|Canberra Acton|Canterbury=Canterbury Park|Carinda|Carnarvon|Carrathool|Casterton|Caulfield=Caulfield Heath|Ceduna|Cessnock=Wine Country|Charleville|Charters Towers|Chinchilla|Clare=Clare Valley|Clermont|Clifton|Cloncurry|Cobar|Coffs Harbour|Colac|Coleraine|Collarenebri|Come By Chance|Condobolin|Cooktown|Coolgardie|Cooma|Corfield|Corowa|Cranbourne=Southside Cranbourne=Cranbourne Trn|Crookwell|Cunnamulla|Dalby|Deagon|Dederang|Deepwater|Deniliquin|Derby|Dingo|Donald|Dongara=Dongara Irwin|Doomben|Drouin|Duck Creek|Dunkeld|Eagle Farm|Edenhope|Eidsvold|Einasleigh|Emerald|Enngonia|Esk|Esperance=Esperance Bay|Eulo|Ewan|Fannie Bay|Flemington|Flinton|Gatton=Lockyer Valley|Gayndah|Geraldton|Geurie|Gilgandra|Gladstone|Glen Innes|Gold Coast|Goondiwindi|Gordonvale|Great Western|Gregory Downs=Gregory|Grenfell|Gulargambone|Gulgong|Gundagai=Gundagai Adelong|Gympie|Hanging Rock|Harden|Hawker|Hawkesbury|Hay|Hillston|Holbrook|Home Hill|Hughenden|Ilfracombe|Illawarra Grange|Ingham|Injune|Innisfail|Isisford|Jamestown|Jandowae|Jerilderie|Julia Creek|Junction=Gascoyne Junction|Jundah|Katherine|Kembla Grange=Kembla|Kensington=Randwick Kensington|Kerang|Kilcoy|Kingscote=Kangaroo Island|Kojonup|Kumbia|Kununurra|Kyneton|Landor|Lark Hill|Laura|Laverton|Leinster|Leonora|Lightning Ridge|Lock|Lockhart|Longford|Longreach|Louth|Mackay|Mallawa|Manangatang|Mansfield|Marble Bar|Mareeba|Marthaguy|Mataranka|Maxwelton|McKinlay|Meekatharra|Mendooran|Merriwa|Merton|Middlemount|Millicent|Mindarie Halidon=Halidon|Mingenew|Mitchell|Moe|Monto|Moonee Valley=The Valley=Valley|Moora|Mornington|Morphettville=Morphettville Parks|Mortlake|Moruya|Morven|Moulamein|Mount Barker|Mount Garnet|Mount Isa|Mount Magnet|Mount Perry|Mudgee|Mungery|Mungindi|Murray Bridge=Murray Bridge GH=Murray Bdge GH=Gifford Hill|Murtoa|Murwillumbah|Muttaburra|Nanango|Naracoorte|Narrandera|Narromine|Newman|Nhill|Noorama|Norseman|Nyngan|Oak Park|Oakbank|Pakenham=Southside Pakenham|Penola|Penong|Penshurst|Pingrup|Pooncarie|Port Hedland|Port Lincoln|Port Macquarie|Prairie|Quambone|Queanbeyan|Quilpie|Quirindi|Quorn|Randwick=Royal Randwick|Ravensthorpe|Roebourne|Roma|Rosehill=Rosehill Gardens|Roxby Downs|Sandown=Sandown Hillside=Sandown Lakeside=Ladbrokes Park=Ladbrokes Park Hillside=Ladbrokes Park Lakeside|Sapphire Coast=Bega|Scone|Seymour|Spreyton|Springsure|St George|Stamford|Stanthorpe|Stony Creek|Streaky Bay|Sunshine Coast=Corbould Park|Surat|Swifts Creek|Tabulam|Talmoi|Talwood|Tambo|Tara|Taroom|Tatura|Tennant Creek|Texas|Thangool|Timber Creek|Tocumwal|Tomingley|Toodyay|Toowoomba=Clifford Park|Tottenham|Towong|Trangie|Tullibigeal|Tumbarumba|Tumut|Tuncurry|Twin Hills|Wagga Riverside=Murrumbidgee|Walcha|Walgett|Wandoan|Warialda|Warra|Warracknabeal|Warren|Warwick|Warwick Farm|Wean|Wellington|Wentworth|Werribee|Winton=Winton Aus|Wodonga|Wondai|Woolamai|Wyandra|Wyong|Yalgoo|Yass|Yea|Yeppoon|York',
gd: 'Bundaberg|Casino|Darwin|Gosford|Grafton|Gunnedah|Healesville|Murray Bridge=Murray Bdge|Nowra=Shoalhaven|Rockhampton=Callaghan Park|Sale|Sandown|Sandown Park|Townsville=Cluden|Traralgon|Warrnambool',
gdh: 'Ballarat|Bathurst|Bendigo|Cranbourne|Dubbo|Geelong|Goulburn|Hobart=Elwick|Horsham|Launceston=Mowbray|Mount Gambier|Northam|Wagga=Wagga Wagga=Riverina Paceway',
gh: 'Albany|Albury|Ararat|Bunbury|Collie|Cowra|Echuca|Forbes|Griffith|Hamilton|Kilmore|Kimba|King Island|Leeton|Mildura|Narrogin|Parkes|Pinjarra=Pinjarra Park=Pinjarra Scarpside|Port Augusta|Stawell|Swan Hill|Terang|Wangaratta|Yarra Valley=Yarra Glen',
ghD: 'Broken Hill|Canberra=Thoroughbred Park|Newcastle=Broadmeadow|Tamworth|Young=Burrangong',
gD: 'Cairns=Cannon Park|Coonabarabran|Coonamble|Ipswich|Kempsey|Lismore|Moree|Wauchope',
gDH: 'Armidale|Devonport|Muswellbrook',
gH: 'Cootamundra|Gawler Barossa|Gunbower|Inverell|Kalgoorlie|Narrabri|Orange=Towac Park|St Arnaud|Strathalbyn',
gdH: 'Gawler|Taree=Bushland Drive',
d: 'Angle Park|Bulli|Cannington|Capalaba|Lithgow|Maitland|Mandurah|Murray Bridge Straight|The Gardens=Ladbrokes Gardens=Gardens|The Meadows=Meadows=Meadows MEP|The Q=Q1 Lakeside=Q2 Parklands=Q Lakeside=Q Parklands=Q Straight=Q1=Q2=The Q Straight=The Q Lakeside=The Q Parklands|Winnellie Park=Winnellie',
dg: 'Richmond',
dh: 'Shepparton|Temora|Warragul',
D: 'Dapto|Potts Park|Wentworth Park=Wenty Park|Tweed Heads',
hD: 'Albion Park',
h: 'Bankstown|Birchip|Blayney|Boort|Bridgetown|Burnie|Busselton|Carrick=Carrick Park|Central Wheatbelt|Charlton|Cobram|Coolamon|Cowell=Franklin Harbour|Cunderdin|Elmore|Eugowra|Globe Derby=Globe Derby Park|Gloucester Park|Junee|Kapunda|Kellerberrin|Marburg|Maryborough|Melton=Melton Entertainment Park=Tabcorp Park Melton|Menangle=Menangle Park=Tabcorp Park Menangle=Club Menangle=Tabcorp Park|New Norfolk|Nyah|Ouyen|Peak Hill|Penrith|Port Pirie|Redcliffe|Scottsdale|St Marys|Victor Harbor=Victor Harbour|Wagin|Wedderburn|West Wyalong|Whyalla|Williams'
},
NZ: {
g: '~Ascot=Ascot Invercargill|Avondale|Cambridge Synthetic|Dargaville|Ellerslie|Hastings|Kumara|Matamata|Pukekohe=Pukekohe Park|Riccarton=Riccarton Park|Riverton|Rotorua=Arawa Park=Arawa|Ruakaka|Tauherenikau|Taupo|Tauranga|Te Aroha|Te Awamutu|Te Rapa|Te Teko|Thames|Trentham|Waipukurau|Wairoa|Waverley|Woodville|Gisborne=Makaraka|~Wellington',
gh: 'Ashburton|Blenheim=Waterlea|Cromwell|Geraldine=Orari|Gore|Greymouth=Omoto|Hawera|Hokitika|Kurow|Motukarara|New Plymouth=Pukekura=Pukekura Raceway|Oamaru|Omakau|Otaki|Reefton|Timaru=Phar Lap=Phar Lap Raceway|Waikouaiti|Waimate|Westport|Wingatui',
ghD: 'Ascot Park=Invercargill|Cambridge',
gD: 'Awapuni|Wanganui=Whanganui',
gH: '~Stratford',
hD: 'Addington|Palmerston North=Manawatu',
hG: 'Winton|Forbury Park=Forbury',
h: 'Alexandra Park|Amberley|Kaikoura|Methven=Mount Harding|Rangiora|Richmond Park=Nelson|Roxburgh|Wairio|Wyndham',
D: 'Manukau|Hatrick'
},
HK: { g: 'Sha Tin=Shatin|Happy Valley=Happyvalley|Hong Kong|Conghua' },
UK: {
g: 'Aintree|Ascot=Royal Ascot|Ayr|Bangor on Dee=Bangor|Bath|Beverley|Brighton|Carlisle|Cartmel|Catterick=Catterick Bridge|Chelmsford=Chelmsford City|Cheltenham|Chepstow|Chester|Epsom=Epsom Downs|Exeter|Fakenham|Ffos Las|Fontwell=Fontwell Park|Goodwood|Hamilton=Hamilton Park|Haydock=Haydock Park|Hereford|Hexham|Huntingdon|Kelso|Kempton=Kempton Park|Leicester|Lingfield=Lingfield Park|Ludlow|Market Rasen|Musselburgh|Newbury|Newmarket|Newton Abbot|Perth|Plumpton|Pontefract|Redcar|Ripon|Salisbury|Sandown=Sandown Park|Sedgefield|Southwell|Stratford=Stratford on Avon|Taunton|Thirsk|Uttoxeter|Warwick|Wetherby|Wincanton|Windsor|Worcester|York',
gd: 'Doncaster|Newcastle|Nottingham|Yarmouth=Great Yarmouth',
gD: 'Wolverhampton',
dG: 'Towcester',
d: 'Central Park=Sittingbourne|Dunstall Park|Harlow|Hove=Brighton and Hove|Kinsley|Monmore=Monmore Green|Pelaw Grange=Star Pelaw|Romford|Sheffield=Owlerton|Sunderland|Valley',
D: 'Crayford|Henlow|Mildenhall=Suffolk Downs|Oxford|Perry Barr|Peterborough|Poole|Swindon'
},
IE: {
g: 'Ballinrobe|Bellewstown|Curragh=The Curragh|Down Royal|Downpatrick|Fairyhouse|Gowran=Gowran Park|Kilbeggan|Killarney|Laytown|Leopardstown|Listowel|Naas|Navan|Punchestown|Roscommon|Sligo|Tipperary|Tramore|Wexford',
gd: 'Clonmel|Cork|Dundalk|Galway|Limerick|Thurles',
d: 'Curraheen Park=Curraheen|Drumbo Park=Drumbo|Enniscorthy|Kilkenny|Lifford|Mullingar|Newbridge|Shelbourne Park=Shelbourne|Tralee|Waterford|Youghal',
D: '~Longford'
},
JP: { g: 'Tokyo|Nakayama|Kyoto|Hanshin|Chukyo|Niigata|Fukushima|Kokura|Sapporo|Hakodate|Oi=Ohi=Tokyo City Keiba|Kawasaki|Funabashi|Urawa|Sonoda|Himeji|Morioka|Mizusawa|Saga|Kochi|Kanazawa|Kasamatsu|Nagoya|Mombetsu=Monbetsu|Obihiro' },
SG: { G: 'Kranji=Singapore' },
ZA: { g: 'Kenilworth|Durbanville|Turffontein|Vaal|Fairview|Greyville|Scottsville|Flamingo Park', G: 'Clairwood|Arlington' },
AE: { g: 'Meydan=Dubai|Jebel Ali|Abu Dhabi|Al Ain|Sharjah' },
SA: { g: 'King Abdulaziz=Riyadh=Saudi Cup|Taif=King Khalid' },
KR: { g: 'Seoul|Busan|Jeju|Yeongcheon' },
US: {
g: 'Aqueduct|Arapahoe Park|~Belmont|Belmont Park|Belterra Park|~Canterbury Park|Charles Town|Churchill Downs|Colonial Downs|Del Mar|Delaware Park|Delta Downs|Ellis Park|Emerald Downs|Evangeline Downs|Fair Grounds|Fair Meadows|Fairmount Park|Finger Lakes|Fonner Park|Gulfstream=Gulfstream Park|Horseshoe Indianapolis=Indiana Grand|Keeneland|Kentucky Downs|Laurel Park=Laurel|Lone Star=Lone Star Park|Los Alamitos|Louisiana Downs|Mahoning Valley|Monmouth Park=Monmouth|Mountaineer|Oaklawn=Oaklawn Park|Parx=Parx Racing|Penn National|Pimlico|Pleasanton|Prairie Meadows|Presque Isle=Presque Isle Downs|Remington Park|Retama Park|Ruidoso Downs|Sam Houston|Santa Anita|Saratoga|Sunland Park|Tampa Bay=Tampa Bay Downs|Thistledown|Turf Paradise|Turfway Park=Turfway|Will Rogers Downs|Zia Park',
gh: 'Hawthorne|Meadowlands=The Meadowlands',
h: 'Batavia Downs|Buffalo Raceway|Cal Expo|Dayton Raceway|Dover Downs|Freehold|Harrahs Philadelphia|Harrington|Hoosier Park|~The Meadows|Miami Valley|Monticello|Northfield Park|Northville Downs|Ocean Downs|Plainridge|Pocono=Pocono Downs|Red Mile=The Red Mile|Rosecroft|Running Aces|Saratoga Harness|Scioto Downs|Tioga Downs|Vernon Downs|Yonkers',
G: 'Golden Gate Fields=Golden Gate', H: 'Pompano Park=Pompano'
},
CA: { g: 'Woodbine|Fort Erie|Assiniboia Downs|~Hastings|Hastings Park', gh: 'Century Mile', h: 'Mohawk=Woodbine Mohawk Park|Flamboro Downs=Flamboro|Georgian Downs|Western Fair|Rideau Carleton|Grand River|Fraser Downs' },
FR: {
g: 'ParisLongchamp=Longchamp=Paris Longchamp|Chantilly|Deauville|Clairefontaine|Saint Cloud|Auteuil|Compiegne|Fontainebleau|Dieppe|Le Touquet|Dax|La Teste|Tarbes|Moulins|Lyon La Soie|Senonnes',
gh: 'Enghien|Cagnes sur Mer=Cagnes|Lyon Parilly=Lyon|Marseille Borely=Marseille|Marseille Vivaux|Toulouse|Bordeaux=Le Bouscat|Nantes|Angers|Strasbourg|Le Croise Laroche|Mont de Marsan|Pau|Vichy|Nancy=Nancy Brabois|Vittel|Craon|Le Lion dAngers|Pornichet|Hyeres|Salon de Provence|Cavaillon|Agen=Agen Le Garenne|Argentan|Chartres|Cherbourg|Lisieux|Le Mans|Reims|Feurs|Chatelaillon|Evreux|Saint Malo|Saint Brieuc|Cholet|Aix les Bains|Divonne|Cordemais|Wissembourg|Saint Galmier|Les Sables dOlonne|Chateaubriant|Le Mont Saint Michel|Langon|Rambouillet|Machecoul|Pontchateau|Lignieres|Maure de Bretagne',
h: 'Vincennes|Amiens|Cabourg|Caen|Laval|Meslay du Maine|La Capelle|Graignes|Mauquenchy|Beaumont de Lomagne|Vire',
G: 'Maisons Laffitte'
},
SE: { g: 'Bro Park|Goteborg Galopp|Jagersro Galopp', gh: 'Jagersro', h: 'Solvalla|Aby|Amal|Arjang|Arvika|Axevalla|Bergsaker|Boden|Bollnas|Dannero|Eskilstuna|Farjestad|Gavle|Hagmyren|Halmstad|Hoting|Kalmar|Lindesberg|Lycksele|Mantorp|Orebro|Ostersund|Oviken|Rattvik|Romme|Skelleftea|Solanget|Tingsryd|Umaker|Vaggeryd|Visby' },
NO: { g: 'Ovrevoll', h: 'Bjerke|Jarlsberg|Momarken|Klosterskogen|Forus|Leangen|Biri|Bergen|Sorlandet|Harstad' },
DK: { g: 'Klampenborg', h: 'Charlottenlund|Skive', gh: 'Aalborg|Odense|Aarhus=Arhus' },
FI: { h: 'Vermo|Kuopio|Lappeenranta|Mikkeli|Pori|Seinajoki|Jyvaskyla|Rovaniemi|Forssa|Joensuu|Kouvola' },
DE: { g: 'Baden Baden|Cologne=Koln|Dusseldorf|Hoppegarten|Hannover|Krefeld|Dortmund|Hamburg Horn', gh: 'Hamburg|Munich=Munchen|Berlin', h: 'Gelsenkirchen|Berlin Mariendorf' },
MY: { g: 'Selangor=Sungai Besi=Kuala Lumpur|Penang|Perak=Ipoh' },
MO: { G: 'Macau=Taipa' },
BH: { g: 'Sakhir=Bahrain' }, QA: { g: 'Al Rayyan=Doha' }, MU: { g: 'Champ de Mars=Mauritius' },
AR: { g: 'Palermo|San Isidro|La Plata' }
};
// Ordinary words and first names: only a track when a race number sits beside them or they stand alone.
var WEAK = words('alexandra|alpha|angers|avoca|bath|bell|berlin|bluff|bourke|bowen|carrick|casino|charlton|chester|clare|clifton|collie|cork|derby|dingo|donald|dubai|emerald|gardens|gladstone|gore|great western|gregory|griffith|hamilton|harden|harrington|hastings|hawker|hay|holbrook|hong kong|junction|katherine|kensington|laura|laurel|laval|lock|lone star|lyon|mackay|mansfield|meadows|melton|merton|mitchell|nelson|oi|orange|oxford|palermo|parkes|pau|perth|phar lap|poole|prairie|q1|q2|richmond|roma|saga|sale|scone|seoul|seymour|singapore|stamford|surat|swindon|tara|texas|thames|tokyo|valley|waterford|wellington|williams|windsor|warren|york|young|boden|romme|bergen|pori|vire|dax|kyoto|amal|visby|bahrain|macau|mauritius|st george|st marys|victor harbor|waverley|winton|home hill|come by chance|wine country|happyvalley|spreyton|central park|golden gate|marseille|paris longchamp|nice|chelmsford|brighton|sheffield|sunderland|galway|limerick|red mile|lakeside');
function words(s) { var o = {}; s.split('|').forEach(function (w) { o[w] = 1; }); return o; }

var LET = { g: 'horses', h: 'trots', d: 'dogs' };
function clean(s) {
  return String(s == null ? '' : s).replace(/([A-Za-z]{3})R(\d{1,2})\b/g, '$1 R$2')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[ÆæØøßŒœ]/g, function (c) { return ({ 'Æ': 'ae', 'æ': 'ae', 'Ø': 'o', 'ø': 'o', 'ß': 'ss' })[c] || 'oe'; })
    .toLowerCase().replace(/['’‘`]/g, '').replace(/&/g, ' and ').replace(/[–—−_]/g, '-');
}
function word(w) { return w === 'mt' ? 'mount' : w === 'saint' || w === 'ste' ? 'st' : w; }
function key(s) { return (clean(s).match(/[a-z0-9]+/g) || []).map(word).join(' '); }

var INDEX = {}, MAXW = 1;
Object.keys(DATA).forEach(function (cc) {
  Object.keys(DATA[cc]).forEach(function (letters) {
    var live = letters.replace(/[A-Z]/g, ''), gone = letters.replace(/[a-z]/g, '').toLowerCase();
    if (!live) { live = gone; gone = ''; }
    var codes = 'ghd'.split('').filter(function (c) { return live.indexOf(c) > -1; }).map(function (c) { return LET[c]; });
    var old = gone.split('').filter(Boolean).map(function (c) { return LET[c]; });
    DATA[cc][letters].split('|').forEach(function (item) {
      var minor = item[0] === '~', names = item.replace('~', '').split('=');
      names.forEach(function (n) {
        var k = key(n), list = INDEX[k] || (INDEX[k] = []);
        MAXW = Math.max(MAXW, k.split(' ').length);
        var e = { track: names[0].replace(/ d([AO])/, " d'$1"), country: cc, codes: codes, old: old, minor: minor };
        // One entry per country and name; the one naming more codes wins (Sandown, Cranbourne, Murray Bridge).
        var i = list.findIndex(function (x) { return x.country === cc; });
        if (i < 0) list.push(e); else if (codes.length > list[i].codes.length) list[i] = e;
      });
    });
  });
});

var AU = ['AU'], CTRY = {};
function ctry(list, names) { names.split('|').forEach(function (n) { CTRY[n] = list; }); }
ctry(AU, 'au|aus|australia|vic|nsw|qld|tas|act|nt|wa|victoria|new south wales|queensland|tasmania|south australia|western australia|northern territory');
ctry(['AU', 'ZA', 'SA'], 'sa');   // South Australia first, then South Africa, then Saudi Arabia
ctry(['CA', 'US'], 'ca');
ctry(['UK'], 'uk|gb|gbr|eng|england|sco|scotland|wal|wales|great britain|united kingdom|britain');
ctry(['IE', 'UK'], 'northern ireland');
[['NZ', 'nz|nzl|new zealand'], ['HK', 'hk|hkg|hong kong'], ['IE', 'ie|ire|irl|ireland'], ['JP', 'jp|jpn|japan'], ['SG', 'sg|sgp|sin|singapore'],
 ['ZA', 'za|rsa|saf|zaf|south africa'], ['FR', 'fr|fra|france'], ['US', 'us|usa|united states|america'], ['AE', 'ae|uae|united arab emirates|dubai'],
 ['SA', 'ksa|sau|saudi arabia'], ['KR', 'kr|kor|korea|south korea'], ['SE', 'se|swe|sweden'], ['CA', 'can|canada'], ['DE', 'de|ger|deu|germany'],
 ['NO', 'no|nor|norway'], ['DK', 'dk|den|denmark'], ['FI', 'fi|fin|finland'], ['MY', 'my|mal|mys|malaysia'], ['MO', 'mo|mac|macau'],
 ['BH', 'bh|brn|bahrain'], ['QA', 'qa|qat|qatar'], ['MU', 'mu|mri|mauritius'], ['AR', 'ar|arg|argentina']].forEach(function (p) { ctry([p[0]], p[1]); });
// Safe outside brackets; the rest are ordinary words ("no", "my", "sin").
var BARE = /^(au|aus|vic|nsw|qld|tas|nt|wa|sa|act|nz|hk|uk|gb|usa|uae|rsa|ire|jpn|fra|swe)$/;

var CODE = {};
[['horses', 'horses|horse|gallops|gallop|galloping|thoroughbred|thoroughbreds|horse racing|racing|t|r|g1|synthetic|poly|polytrack|tapeta'],
 ['dogs', 'dogs|dog|greyhound|greyhounds|greyhound racing|g|straight'],
 ['trots', 'trots|trot|trotting|harness|harness racing|h|pacing|pace|paceway|standardbred']].forEach(function (p) {
  p[1].split('|').forEach(function (w) { CODE[w] = p[0]; });
});
delete CODE.g1;
CODE.hounds = 'dogs';
function hintCode(c) { c = key(c); return c === 'racing' ? null : CODE[c] || null; }

// What may sit between a track and its race number.
var FILL = /^(park|gardens|racecourse|raceway|paceway|racetrack|track|course|showgrounds?|race|night|day|twilight|inner|outer|main|turf|dirt|sand|all|weather|aw|rc|tc|jc|club|meeting|mon|tues?|wed|thurs?|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec|[ap]m|aest|aedt|awst|\d{1,2}(st|nd|rd|th)|\d{1,4}(am|pm|m)?)$/;
var RACE = /^(?:[\s\-,:|#.(\[•·\/@]*)(?:race|rce|r)\s*(?:no\.?|number|#|:|-)?\s*0*(\d{1,2})(?![\d:]|\s*(?:m|am|pm)\b)/;

// Walks forward from a track over known words; notes race number, country, code and distance.
function tail(s, at) {
  var r = { race: false, country: null, state: '', code: null, dist: 0 }, m, n = 0;
  while (n++ < 14) {
    var rest = s.slice(at);
    if (!r.race && (m = RACE.exec(rest))) { r.race = true; at += m[0].length; continue; }
    if ((m = /^[\s\-,|]*[(\[]\s*([a-z ]+?)\s*[)\]]/.exec(rest))) {
      var b = m[1];
      if (CTRY[b]) { r.country = r.country || CTRY[b]; r.state = r.state || b; } else if (CODE[b]) r.code = r.code || CODE[b];
      else break;
      at += m[0].length; continue;
    }
    if ((m = /^[\s\-,|:.()\[\]•·\/@]*([a-z0-9]+)/.exec(rest))) {
      var w = m[1], two = /^[\s\-,|(]*(hong kong|new zealand|south africa|united kingdom|south australia|western australia|new south wales|united states)\b/.exec(rest);
      if (two) { r.country = r.country || CTRY[two[1]]; r.state = r.state || two[1]; at += two[0].length; continue; }
      if (BARE.test(w) || (CTRY[w] && w.length > 4)) { r.country = r.country || CTRY[w]; r.state = r.state || w; }
      else if (CODE[w] && w.length > 1) { if (w !== 'racing') r.code = r.code || CODE[w]; }
      else if (FILL.test(w)) { if (/^\d{3,4}m$/.test(w)) r.dist = parseInt(w, 10); }
      else break;
      at += m[0].length; continue;
    }
    break;
  }
  return r;
}

function slipTrack(text, hints) {
  hints = hints || {};
  var s = clean(text), toks = [], m, re = /[a-z0-9]+/g, found = [];
  while ((m = re.exec(s))) toks.push({ w: word(m[0]), a: m.index, b: m.index + m[0].length });
  for (var i = 0; i < toks.length; i++) {
    var k = '', hit = null;
    for (var j = i; j < toks.length && j < i + MAXW; j++) {
      if (j > i && !/^[\s.\-]+$/.test(s.slice(toks[j - 1].b, toks[j].a))) break;
      k += (j > i ? ' ' : '') + toks[j].w;
      if (Object.prototype.hasOwnProperty.call(INDEX, k)) hit = { k: k, a: toks[i].a, b: toks[j].b, i: i, j: j };
    }
    // Longest name at each place; a name inside a longer one is skipped.
    if (hit) { found.push(hit); i = hit.j; }
  }
  var best = null;
  found.forEach(function (f) {
    f.t = tail(s, f.b);
    var before = s.slice(0, f.a), after = s.slice(f.b);
    var ends = /^(\s+(park|gardens|racecourse|raceway|paceway|greyhounds?|harness|trots|dogs|races))?\s*($|[\n\r\-,|•·:()\[\]@\/;]|\.(\s|$))/.test(after);
    var starts = /(^|[\n\r,|•·:()\[\]@\/;]|\s-|\bat)\s*$/.test(before);
    var lead = /(^|[^a-z0-9])(race|r)\s*0*\d{1,2}[\s\-,:|()•·@]*(?:at\s+)?$/.test(before);
    f.rank = f.t.race ? 3 : lead && ends ? 2 : starts && ends ? 1 : WEAK[f.k] ? -1 : 0;
    if (f.rank >= 0 && (!best || f.rank > best.rank)) best = f;
  });
  if (!best) return null;

  // Country and code said beside the track.
  var head = s.slice(0, best.a), c = best.t.country, st = best.t.state, code = best.t.code;
  // "(NZ)" after a runner is where the horse was bred, so a bracket only counts when it opens the line.
  if (!c && !(/\)\s*$/.test(head) && !/(^|[\n|,:\-])\s*\([a-z ]+\)\s*$/.test(head)) && (m = /(?:^|[^a-z0-9])(hong kong|new zealand|south africa|[a-z]+)[\s\-:|(),]*$/.exec(head)) && (CTRY[m[1]] && (BARE.test(m[1]) || m[1].length > 4))) { c = CTRY[m[1]]; st = m[1]; }
  if (!code && (m = /\b(greyhounds?|dogs|harness|trots|trotting|gallops|thoroughbreds?|horse racing)[\s\-:|(),]*(?:(?:race|r)\s*\d+[\s\-:|(),]*)?$/.exec(head))) code = CODE[m[1]];
  if (!code && (m = /\b(greyhounds?|harness|trots|trotting|gallops|thoroughbreds?|horse racing)\b/.exec(s))) code = CODE[m[1]];
  var hc = CTRY[key(hints.country)] || null;
  if (!c && hc) { c = hc; st = key(hints.country); }
  var fromSlip = hintCode(hints.code);
  code = code || fromSlip;

  var list = INDEX[best.k], clash = false, guess = best.rank === 0, sub;
  function runs(e, x) { return e.codes.indexOf(x) > -1 || e.old.indexOf(x) > -1; }
  if (c) {
    sub = [];
    c.some(function (x) { sub = list.filter(function (e) { return e.country === x; }); return sub.length; });
    if (sub.length) list = sub; else { clash = true; c = null; }
  }
  if (code) {
    sub = list.filter(function (e) { return runs(e, code); });
    if (sub.length) list = sub; else { clash = true; code = null; }
  }
  if (!c) {
    sub = list.filter(function (e) { return !e.minor; });
    if (sub.length) list = sub;
    if (list.length > 1) guess = true;
  }
  var e = list[0], codes = e.codes.slice(), open = codes;
  if (code && codes.indexOf(code) < 0) codes.push(code);

  // Nothing said the code: narrow it by what the slip gives away.
  if (!code && codes.length > 1) {
    var at = /([a-z][a-z .\-]*?)\s*(?:@|\bat\b)\s*$/.exec(head.slice(-60)), moved = at && INDEX[key(at[1])];
    if (moved) { sub = open.filter(function (x) { return moved[0].codes.indexOf(x) > -1; }); if (sub.length) open = sub; } // "Wangaratta @ Shepparton"
    if (best.t.dist >= 1000) open = open.filter(function (x) { return x !== 'dogs'; });
    if (best.k === 'richmond' && e.country === 'AU') { if (st === 'nsw') open = ['dogs']; if (st === 'qld') open = ['horses']; }
    if (open.length > 1 && best.t.dist >= 200 && best.t.dist < 780 && open.indexOf('dogs') > -1) { open = ['dogs']; guess = true; }
    // Sponsors' names go on the gallops course: "Sportsbet-Ballarat", "bet365 Park Kilmore".
    if (open.length > 1 && open.indexOf('horses') > -1 && /(\b(sportsbet|ladbrokes|bet365|picklebet|palmerbet|tab|neds|betfair|pointsbet|unibet)(-|\s+park\s+)|\b(aquis( park)?|apiam|southside|thomas farms( rc)?)\s+)$/.test(head)) { open = ['horses']; guess = true; }
    code = open.length === 1 ? open[0] : null;
  } else if (!code) code = codes[0];

  var sure = !guess && !!code && !clash;
  if (e.country === 'HK') sure = best.rank > 0 && best.k !== 'conghua';
  return { track: e.track, country: e.country, codes: codes, code: code, sure: sure };
}
window.slipTrack = slipTrack;
})();
