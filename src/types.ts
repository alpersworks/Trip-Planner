export type TravelPace = "yavas" | "orta" | "hizli" | "maraton";

export type StopCategory =
  | "gezi"
  | "yemek"
  | "atistirmalik"
  | "kafe"
  | "gece"
  | "etkinlik"
  | "sinema"
  | "romantik"
  | "alisveris"
  | "doga";

export interface ExternalSource {
  title: string;
  uri: string;
}

export interface UpcomingEvent {
  name: string;
  dateRange: string;
  venue: string;
  category: string;
  description: string;
  sourceUrl?: string;
}

export interface DestinationInsights {
  events: UpcomingEvent[];
  localTips: string[];
  transportSummary: string;
  weatherOrSeasonNote: string;
  sources: ExternalSource[];
}

export interface PlaceGuideData {
  summary: string;
  openingHours: string;
  estimatedCost: string;
  highlights: string[];
  foodOrDrinkTips: string;
  gettingThere: string;
  bestTimeToVisit: string;
  sources: ExternalSource[];
  sourceType?: "open-data" | "basic" | "ai";
}

export type HoursVerificationStatus = "verified" | "closed_warning" | "unverified";

export interface LocationDetails {
  name: string;
  description: string;
  anecdote: string;
  duration: string;
  lat: number;
  lng: number;
  suggestedTime: string;
  extraPlaces: string[];
  address: string;
  category?: StopCategory;
  practicalTip?: string;
  transportFromPrev?: string;
  openingHours?: string;
  hoursStatus?: HoursVerificationStatus;
  hoursNote?: string;
  isVisited?: boolean;
  isIgnored?: boolean;
  isNextDay?: boolean;
}

export interface DayPlan {
  dayNumber: number;
  date?: string;
  title: string;
  color: string;
  city?: string;
  district?: string;
  startHour?: string;
  endHour?: string;
  locations: LocationDetails[];
}

export interface ItineraryData {
  totalHours: number;
  availableHours: number;
  pace?: TravelPace;
  days: DayPlan[];
  insights?: DestinationInsights;
}

export interface NearbyPlace {
  name: string;
  description: string;
  distance: string;
  address?: string;
  lat?: number;
  lng?: number;
  category?: StopCategory;
  estimatedDuration?: string;
}

export interface DayHourConfig {
  dayNumber: number;
  startHour: string; // "06:00" .. "20:00"
  endHour: string;   // "16:00" .. "29:00" (24:00 = 00:00, 29:00 = 05:00 next night)
  targetLocationsCount: number;
  city?: string;
  district?: string;
}

export interface PlanInputs {
  country: string;
  cities: string;
  arrivalDate: string;
  arrivalTime: string;
  departureDate: string;
  departureTime: string;
  accommodation: string;
  planType: "days" | "flights";
  daysCount: number;
  travelStyle: string;
  travelStyles?: string[];
  pace: TravelPace;
  districts?: string;
  globalStartHour?: string;
  globalEndHour?: string;
  customizeDayHours?: boolean;
  dayHours?: DayHourConfig[];
}

export interface DayModificationResponse {
  mode: "updated" | "suggestions";
  assistantNote: string;
  updatedLocations?: LocationDetails[];
  suggestedSpots?: LocationDetails[];
  sources: ExternalSource[];
}

export interface ResearchAnswer {
  query: string;
  answer: string;
  bulletPoints: string[];
  sources: ExternalSource[];
}
