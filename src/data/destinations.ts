export interface CityData {
  name: string;
  districts: string[];
}

export interface DestinationData {
  [countryName: string]: CityData[];
}

export const DESTINATIONS: DestinationData = {
  "Turkey": [
    { name: "Istanbul", districts: ["Karaköy", "Beşiktaş", "Kadıköy", "Üsküdar", "Eminönü", "Beyoğlu", "Sultanahmet", "Şişli", "Nişantaşı", "Moda", "Ortaköy", "Sarıyer", "Balat", "Fatih"] },
    { name: "Izmir", districts: ["Alsancak", "Karşıyaka", "Alaçatı", "Çeşme", "Urla", "Bornova", "Bostanlı", "Konak", "Foça", "Seferihisar", "Şirince", "Ephesus / Selçuk"] },
    { name: "Ankara", districts: ["Çankaya", "Kızılay", "Tunalı Hilmi", "Bahçelievler", "Keçiören", "Altındağ", "Ulus", "Gölbaşı", "Eymir", "Anıttepe", "Kavaklıdere"] },
    { name: "Antalya", districts: ["Kaleiçi", "Konyaaltı", "Lara", "Alanya", "Kaş", "Kemer", "Belek", "Manavgat", "Olympos", "Kalkan", "Adrasan"] },
    { name: "Muğla", districts: ["Bodrum", "Fethiye", "Marmaris", "Datça", "Göcek", "Akyaka", "Ölüdeniz", "Köyceğiz", "Ortaca"] },
    { name: "Bursa", districts: ["Osmangazi", "Nilüfer", "Yıldırım", "Gölyazı", "Mudanya", "Trilye", "Cumalıkızık", "Uludağ"] },
    { name: "Cappadocia (Nevşehir)", districts: ["Göreme", "Ürgüp", "Uçhisar", "Avanos", "Ortahisar", "Zelve", "Derinkuyu", "Kaymaklı"] },
  ],
  "Italy": [
    { name: "Rome", districts: ["Trastevere", "Monti", "Campo de' Fiori", "Prati", "Centro Storico", "Testaccio", "Vatican Area", "Colosseo", "Parioli"] },
    { name: "Florence", districts: ["Centro Storico", "San Giovanni", "Santa Croce", "Santo Spirito", "San Lorenzo", "Oltrarno", "Piazzale Michelangelo"] },
    { name: "Venice", districts: ["San Marco", "Cannaregio", "San Polo", "Dorsoduro", "Castello", "Santa Croce", "Murano", "Burano", "Lido"] },
    { name: "Milan", districts: ["Duomo", "Brera", "Navigli", "Porta Nuova", "Isola", "San Siro", "Porta Romana", "Quadrilatero della Moda"] },
  ],
  "France": [
    { name: "Paris", districts: ["Le Marais", "Montmartre", "Latin Quarter", "Saint-Germain-des-Prés", "Champs-Élysées", "Belleville", "Canal Saint-Martin", "Opéra", "Bastille", "Montparnasse"] },
    { name: "Nice", districts: ["Vieux Nice", "Promenade des Anglais", "Cimiez", "Port de Nice", "Jean-Médecin", "Mont Boron"] },
    { name: "Lyon", districts: ["Vieux Lyon", "Presqu'île", "Croix-Rousse", "Confluence", "Part-Dieu", "Fourvière"] },
  ],
  "Spain": [
    { name: "Barcelona", districts: ["Gothic Quarter", "Eixample", "El Born", "Gràcia", "Barceloneta", "El Raval", "Poblenou", "Montjuïc", "Sants"] },
    { name: "Madrid", districts: ["Malasaña", "Chueca", "La Latina", "Retiro", "Puerta del Sol", "Salamanca", "Lavapiés", "Moncloa", "Chamberí"] },
    { name: "Seville", districts: ["Santa Cruz", "Triana", "El Arenal", "Macarena", "Centro", "Los Remedios"] },
  ],
  "United Kingdom": [
    { name: "London", districts: ["Soho", "Westminster", "Covent Garden", "Camden Town", "Kensington", "Shoreditch", "Chelsea", "Notting Hill", "Greenwich", "Mayfair", "Marylebone", "London Bridge"] },
  ],
  "Germany": [
    { name: "Berlin", districts: ["Mitte", "Kreuzberg", "Friedrichshain", "Prenzlauer Berg", "Charlottenburg", "Neukölln", "Schöneberg", "Wedding", "Tiergarten"] },
    { name: "Munich", districts: ["Altstadt", "Maxvorstadt", "Schwabing", "Glockenbachviertel", "Ludwigsvorstadt", "Haidhausen", "Nymphenburg"] },
  ],
  "Japan": [
    { name: "Tokyo", districts: ["Shinjuku", "Shibuya", "Ginza", "Asakusa", "Akihabara", "Roppongi", "Harajuku", "Ueno", "Odaiba", "Shimokitazawa", "Tsukiji"] },
    { name: "Kyoto", districts: ["Gion", "Higashiyama", "Arashiyama", "Pontocho", "Fushimi", "Kinkaku-ji Area", "Kyoto Station"] },
  ],
  "United States": [
    { name: "New York", districts: ["Manhattan", "Brooklyn", "Queens", "Williamsburg", "SoHo", "Greenwich Village", "Harlem", "Chelsea", "Astoria", "DUMBO", "Central Park Area"] },
    { name: "Los Angeles", districts: ["Santa Monica", "Hollywood", "Venice Beach", "Beverly Hills", "Downtown LA", "Silver Lake", "Pasadena", "Malibu", "Koreatown"] },
  ],
  "Greece": [
    { name: "Athens", districts: ["Plaka", "Monastiraki", "Syntagma", "Psiri", "Koukaki", "Kolonaki", "Gazi", "Piraeus", "Thiseio"] },
    { name: "Thessaloniki", districts: ["Ladadika", "Ano Poli", "Kalamaria", "Toumba", "City Center", "Nea Paralia"] },
  ],
};
