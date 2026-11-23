export interface CityData {
  name: string;
  districts: string[];
}

export interface DestinationData {
  [countryName: string]: CityData[];
}

export const DESTINATIONS: DestinationData = {
  "Türkiye": [
    { name: "İstanbul", districts: ["Karaköy", "Beşiktaş", "Kadıköy", "Üsküdar", "Eminönü", "Beyoğlu", "Sultanahmet", "Şişli", "Nişantaşı", "Moda", "Ortaköy", "Sarıyer", "Balat", "Fatih"] },
    { name: "İzmir", districts: ["Alsancak", "Karşıyaka", "Alaçatı", "Çeşme", "Urla", "Bornova", "Bostanlı", "Konak", "Foça", "Seferihisar", "Şirince", "Efes / Selçuk"] },
    { name: "Ankara", districts: ["Çankaya", "Kızılay", "Tunalı Hilmi", "Bahçelievler", "Keçiören", "Altındağ", "Ulus", "Gölbaşı", "Eymir", "Anıttepe", "Kavaklıdere"] },
    { name: "Antalya", districts: ["Kaleiçi", "Konyaaltı", "Lara", "Alanya", "Kaş", "Kemer", "Belek", "Manavgat", "Olimpos", "Kalkan", "Adrasan"] },
    { name: "Muğla", districts: ["Bodrum", "Fethiye", "Marmaris", "Datça", "Göcek", "Akyaka", "Ölüdeniz", "Köyceğiz", "Ortaca"] },
    { name: "Bursa", districts: ["Osmangazi", "Nilüfer", "Yıldırım", "Gölyazı", "Mudanya", "Trilye", "Cumalıkızık", "Uludağ"] },
    { name: "Nevşehir", districts: ["Göreme", "Ürgüp", "Uçhisar", "Avanos", "Ortahisar", "Zelve", "Derinkuyu", "Kaymaklı"] },
  ],
  "İtalya": [
    { name: "Roma", districts: ["Trastevere", "Monti", "Campo de' Fiori", "Prati", "Centro Storico", "Testaccio", "Vatikan Çevresi", "Colosseo", "Parioli"] },
    { name: "Floransa", districts: ["Centro Storico", "San Giovanni", "Santa Croce", "Santo Spirito", "San Lorenzo", "Oltrarno", "Piazzale Michelangelo"] },
    { name: "Venedik", districts: ["San Marco", "Cannaregio", "San Polo", "Dorsoduro", "Castello", "Santa Croce", "Murano", "Burano", "Lido"] },
    { name: "Milano", districts: ["Duomo", "Brera", "Navigli", "Porta Nuova", "Isola", "San Siro", "Porta Romana", "Quadrilatero della Moda"] },
  ],
  "Fransa": [
    { name: "Paris", districts: ["Le Marais", "Montmartre", "Latin Quarter", "Saint-Germain-des-Prés", "Champs-Élysées", "Belleville", "Canal Saint-Martin", "Opéra", "Bastille", "Montparnasse"] },
    { name: "Nice", districts: ["Vieux Nice", "Promenade des Anglais", "Cimiez", "Port de Nice", "Jean-Médecin", "Mont Boron"] },
    { name: "Lyon", districts: ["Vieux Lyon", "Presqu'île", "Croix-Rousse", "Confluence", "Part-Dieu", "Fourvière"] },
  ],
  "İspanya": [
    { name: "Barselona", districts: ["Gothic Quarter", "Eixample", "El Born", "Gràcia", "Barceloneta", "El Raval", "Poblenou", "Montjuïc", "Sants"] },
    { name: "Madrid", districts: ["Malasaña", "Chueca", "La Latina", "Retiro", "Puerta del Sol", "Salamanca", "Lavapiés", "Moncloa", "Chamberí"] },
    { name: "Sevilla", districts: ["Santa Cruz", "Triana", "El Arenal", "Macarena", "Centro", "Los Remedios"] },
  ],
  "İngiltere": [
    { name: "Londra", districts: ["Soho", "Westminster", "Covent Garden", "Camden Town", "Kensington", "Shoreditch", "Chelsea", "Notting Hill", "Greenwich", "Mayfair", "Marylebone", "London Bridge"] },
  ],
  "Almanya": [
    { name: "Berlin", districts: ["Mitte", "Kreuzberg", "Friedrichshain", "Prenzlauer Berg", "Charlottenburg", "Neukölln", "Schöneberg", "Wedding", "Tiergarten"] },
    { name: "Münih", districts: ["Altstadt", "Maxsoftstadt", "Schwabing", "Glockenbachviertel", "Ludwigsvorstadt", "Haidhausen", "Nymphenburg"] },
  ],
  "Japonya": [
    { name: "Tokyo", districts: ["Shinjuku", "Shibuya", "Ginza", "Asakusa", "Akihabara", "Roppongi", "Harajuku", "Ueno", "Odaiba", "Shimokitazawa", "Tsukiji"] },
    { name: "Kyoto", districts: ["Gion", "Higashiyama", "Arashiyama", "Pontocho", "Fushimi", "Kinkaku-ji Çevresi", "Kyoto İstasyonu"] },
  ],
  "ABD": [
    { name: "New York", districts: ["Manhattan", "Brooklyn", "Queens", "Williamsburg", "Soho", "Greenwich Village", "Harlem", "Chelsea", "Astoria", "DUMBO", "Central Park Çevresi"] },
    { name: "Los Angeles", districts: ["Santa Monica", "Hollywood", "Venice Beach", "Beverly Hills", "Downtown LA", "Silver Lake", "Pasadena", "Malibu", "Koreatown"] },
  ],
  "Yunanistan": [
    { name: "Atina", districts: ["Plaka", "Monastiraki", "Syntagma", "Psiri", "Koukaki", "Kolonaki", "Gazi", "Pire", "Thiseio"] },
    { name: "Selanik", districts: ["Ladadika", "Ano Poli", "Kalamaria", "Toumba", "Kentro", "Nea Paralia"] },
  ]
};
