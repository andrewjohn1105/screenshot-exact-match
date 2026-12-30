import { normalizeLanguageTag } from "./speech";
import type { Language } from "./types";

export interface StationPronunciationEntry {
  id: string;
  canonical: string;
  aliases: readonly string[];
  codes?: readonly string[];
  spoken: Record<Language, string>;
}

/**
 * Curated Indian railway station pronunciation dictionary.
 * Each entry maps exclusively to one physical railway station; distinct terminals
 * (e.g., Chennai Egmore vs Chennai Central, Ernakulam Jn vs Ernakulam Town,
 * Mumbai CSMT vs Mumbai Central vs LTT, New Delhi vs Hazrat Nizamuddin) remain separate.
 */
export const INDIAN_STATION_PRONUNCIATIONS: readonly StationPronunciationEntry[] = [
  // Chennai & Northern Tamil Nadu
  {
    id: "chennai-egmore",
    canonical: "Chennai Egmore",
    aliases: ["Madras Egmore", "Chennai Egmore Station", "சென்னை எழும்பூர்", "चेन्नई एगमोर"],
    codes: ["MS"],
    spoken: { ta: "சென்னை எழும்பூர்", hi: "चेन्नई एगमोर", en: "Chennai Egmore" },
  },
  {
    id: "chennai-central",
    canonical: "Chennai Central",
    aliases: [
      "MGR Chennai Central",
      "Dr. MGR Chennai Central",
      "Dr. M.G.R. Chennai Central",
      "Madras Central",
      "சென்னை சென்ட்ரல்",
      "டாக்டர் எம்.ஜி.ஆர். சென்னை சென்ட்ரல்",
      "चेन्नई सेंट्रल",
    ],
    codes: ["MAS"],
    spoken: { ta: "சென்னை சென்ட்ரல்", hi: "चेन्नई सेंट्रल", en: "Chennai Central" },
  },
  {
    id: "mgr-chennai-central-full",
    canonical: "Puratchi Thalaivar Dr. M.G. Ramachandran Central",
    aliases: [
      "Puratchi Thalaivar Dr. MGR Central",
      "Puratchi Thalaivar Dr. M.G. Ramachandran Chennai Central",
    ],
    spoken: {
      ta: "புரட்சித் தலைவர் டாக்டர் எம் ஜி ஆர் சென்னை சென்ட்ரல்",
      hi: "पुरच्चि तलैवर डॉक्टर एम जी आर चेन्नई सेंट्रल",
      en: "Puratchi Thalaivar Doctor M G R Chennai Central",
    },
  },
  {
    id: "chennai-beach",
    canonical: "Chennai Beach",
    aliases: ["Madras Beach", "சென்னை கடற்கரை", "चेन्नई बीच"],
    codes: ["MSB"],
    spoken: { ta: "சென்னை கடற்கரை", hi: "चेन्नई बीच", en: "Chennai Beach" },
  },
  {
    id: "st-thomas-mount",
    canonical: "St. Thomas Mount",
    aliases: ["Saint Thomas Mount", "St Thomas Mount", "செயின்ட் தாமஸ் மவுண்ட்", "सेंट थॉमस माउंट"],
    codes: ["STM"],
    spoken: { ta: "செயின்ட் தாமஸ் மவுண்ட்", hi: "सेंट थॉमस माउंट", en: "Saint Thomas Mount" },
  },
  {
    id: "t-nagar",
    canonical: "T. Nagar",
    aliases: ["T Nagar", "Thyagaraya Nagar", "தி நகர்", "टी नगर"],
    spoken: { ta: "தி நகர்", hi: "टी नगर", en: "T. Nagar" },
  },
  {
    id: "guindy",
    canonical: "Guindy",
    aliases: ["கிண்டி", "गिंडी"],
    codes: ["GDY"],
    spoken: { ta: "கிண்டி", hi: "गिंडी", en: "Guindy" },
  },
  {
    id: "mambalam",
    canonical: "Mambalam",
    aliases: ["மாம்பலம்", "माम्बलम"],
    codes: ["MBM"],
    spoken: { ta: "மாம்பலம்", hi: "माम्बलम", en: "Mambalam" },
  },
  {
    id: "perambur",
    canonical: "Perambur",
    aliases: ["பெரம்பூர்", "पेरम्बूर"],
    codes: ["PER"],
    spoken: { ta: "பெரம்பூர்", hi: "पेरम्बूर", en: "Perambur" },
  },
  {
    id: "avadi",
    canonical: "Avadi",
    aliases: ["ஆவடி", "आवडी"],
    codes: ["AVD"],
    spoken: { ta: "ஆவடி", hi: "आवडी", en: "Avadi" },
  },
  {
    id: "tambaram",
    canonical: "Tambaram",
    aliases: ["தாம்பரம்", "ताम्बरम"],
    codes: ["TBM"],
    spoken: { ta: "தாம்பரம்", hi: "ताम्बरम", en: "Tambaram" },
  },
  {
    id: "chengalpattu",
    canonical: "Chengalpattu",
    aliases: ["Chingleput", "Chengalpet", "செங்கல்பட்டு", "चेंगलपट्टु"],
    codes: ["CGL"],
    spoken: { ta: "செங்கல்பட்டு", hi: "चेंगलपट्टु", en: "Chengalpattu" },
  },
  {
    id: "arakkonam",
    canonical: "Arakkonam",
    aliases: ["Arkonam", "அரக்கோணம்", "अरक्कोणम"],
    codes: ["AJJ"],
    spoken: { ta: "அரக்கோணம்", hi: "अरक्कोणम", en: "Arakkonam" },
  },
  {
    id: "katpadi",
    canonical: "Katpadi",
    aliases: ["காட்பாடி", "काटपाडी"],
    codes: ["KPD"],
    spoken: { ta: "காட்பாடி", hi: "काटपाडी", en: "Katpadi" },
  },
  {
    id: "vellore-cantonment",
    canonical: "Vellore Cantonment",
    aliases: ["Vellore Cantt", "Vellore Cantt.", "வேலூர் கன்டோன்மென்ட்", "वेल्लोर कैंटोनमेंट"],
    codes: ["VLR"],
    spoken: { ta: "வேலூர் கன்டோன்மென்ட்", hi: "वेल्लोर कैंटोनमेंट", en: "Vellore Cantonment" },
  },
  {
    id: "jolarpettai",
    canonical: "Jolarpettai",
    aliases: ["Jolarpet", "ஜோலார்பேட்டை", "जोलारपेट्टै"],
    codes: ["JTJ"],
    spoken: { ta: "ஜோலார்பேட்டை", hi: "जोलारपेट्टै", en: "Jolarpettai" },
  },

  // Central, Delta & Southern Tamil Nadu
  {
    id: "villupuram",
    canonical: "Villupuram",
    aliases: ["Viluppuram", "விழுப்புரம்", "विलुप्पुरम"],
    codes: ["VM"],
    spoken: { ta: "விழுப்புரம்", hi: "विलुप्पुरम", en: "Villupuram" },
  },
  {
    id: "puducherry",
    canonical: "Puducherry",
    aliases: ["Pondicherry", "புதுச்சேரி", "பாண்டிச்சேரி", "पुदुच्चेरी"],
    codes: ["PDY"],
    spoken: { ta: "புதுச்சேரி", hi: "पुदुच्चेरी", en: "Puducherry" },
  },
  {
    id: "cuddalore-port",
    canonical: "Cuddalore Port",
    aliases: ["கடலூர் துறைமுகம்", "कडलूर पोर्ट"],
    codes: ["CUPJ"],
    spoken: { ta: "கடலூர் துறைமுகம்", hi: "कडलूर पोर्ट", en: "Cuddalore Port" },
  },
  {
    id: "vriddhachalam",
    canonical: "Vriddhachalam",
    aliases: ["Vridhachalam", "Virudhachalam", "விருத்தாசலம்", "वृद्धाचलम"],
    codes: ["VRI"],
    spoken: { ta: "விருத்தாசலம்", hi: "वृद्धाचलम", en: "Vriddhachalam" },
  },
  {
    id: "tiruchchirappalli",
    canonical: "Tiruchchirappalli",
    aliases: [
      "Tiruchirappalli",
      "Tiruchirapalli",
      "Trichy",
      "Tiruchy",
      "திருச்சிராப்பள்ளி",
      "திருச்சி",
      "तिरुच्चिराप्पल्ली",
      "तिरुचिरापल्ली",
      "त्रिची",
    ],
    codes: ["TPJ"],
    spoken: { ta: "திருச்சிராப்பள்ளி", hi: "तिरुच्चिराप्पल्ली", en: "Tiruchirappalli" },
  },
  {
    id: "thanjavur",
    canonical: "Thanjavur",
    aliases: ["Tanjore", "தஞ்சாவூர்", "तंजावुर"],
    codes: ["TJ"],
    spoken: { ta: "தஞ்சாவூர்", hi: "तंजावुर", en: "Thanjavur" },
  },
  {
    id: "kumbakonam",
    canonical: "Kumbakonam",
    aliases: ["கும்பகோணம்", "कुंभकोणम"],
    codes: ["KMU"],
    spoken: { ta: "கும்பகோணம்", hi: "कुंभकोणम", en: "Kumbakonam" },
  },
  {
    id: "mayiladuthurai",
    canonical: "Mayiladuthurai",
    aliases: ["Mayavaram", "மயிலாடுதுறை", "मयिलाडुतुरै"],
    codes: ["MV"],
    spoken: { ta: "மயிலாடுதுறை", hi: "मयिलाडुतुरै", en: "Mayiladuthurai" },
  },
  {
    id: "nagapattinam",
    canonical: "Nagapattinam",
    aliases: ["நாகப்பட்டினம்", "नागपट्टिनम"],
    codes: ["NGT"],
    spoken: { ta: "நாகப்பட்டினம்", hi: "नागपट्टिनम", en: "Nagapattinam" },
  },
  {
    id: "karaikkudi",
    canonical: "Karaikkudi",
    aliases: ["காரைக்குடி", "कारैकुडी"],
    codes: ["KKDI"],
    spoken: { ta: "காரைக்குடி", hi: "कारैकुडी", en: "Karaikkudi" },
  },
  {
    id: "rameswaram",
    canonical: "Rameswaram",
    aliases: ["Rameshwaram", "இராமேஸ்வரம்", "ராமேஸ்வரம்", "रामेश्वरम"],
    codes: ["RMM"],
    spoken: { ta: "இராமேஸ்வரம்", hi: "रामेश्वरम", en: "Rameswaram" },
  },
  {
    id: "dindigul",
    canonical: "Dindigul",
    aliases: ["திண்டுக்கல்", "डिंडीगुल"],
    codes: ["DG"],
    spoken: { ta: "திண்டுக்கல்", hi: "डिंडीगुल", en: "Dindigul" },
  },
  {
    id: "madurai",
    canonical: "Madurai",
    aliases: ["மதுரை", "मदुरै"],
    codes: ["MDU"],
    spoken: { ta: "மதுரை", hi: "मदुरै", en: "Madurai" },
  },
  {
    id: "virudhunagar",
    canonical: "Virudhunagar",
    aliases: ["விருதுநகர்", "विरुधुनगर"],
    codes: ["VPT"],
    spoken: { ta: "விருதுநகர்", hi: "विरुधुनगर", en: "Virudhunagar" },
  },
  {
    id: "kovilpatti",
    canonical: "Kovilpatti",
    aliases: ["கோவில்பட்டி", "कोविलपट्टी"],
    codes: ["CVP"],
    spoken: { ta: "கோவில்பட்டி", hi: "कोविलपट्टी", en: "Kovilpatti" },
  },
  {
    id: "thoothukudi",
    canonical: "Thoothukudi",
    aliases: ["Tuticorin", "தூத்துக்குடி", "तूतुकुडी"],
    codes: ["TN"],
    spoken: { ta: "தூத்துக்குடி", hi: "तूतुकुडी", en: "Thoothukudi" },
  },
  {
    id: "tirunelveli",
    canonical: "Tirunelveli",
    aliases: ["Tinnevelly", "திருநெல்வேலி", "तिरुनेलवेली"],
    codes: ["TEN"],
    spoken: { ta: "திருநெல்வேலி", hi: "तिरुनेलवेली", en: "Tirunelveli" },
  },
  {
    id: "tenkasi",
    canonical: "Tenkasi",
    aliases: ["தென்காசி", "तेनकासी"],
    codes: ["TSI"],
    spoken: { ta: "தென்காசி", hi: "तेनकासी", en: "Tenkasi" },
  },
  {
    id: "sengottai",
    canonical: "Sengottai",
    aliases: ["Shencottah", "Shenkottai", "செங்கோட்டை", "सेनकोट्टै"],
    codes: ["SCT"],
    spoken: { ta: "செங்கோட்டை", hi: "सेनकोट्टै", en: "Sengottai" },
  },
  {
    id: "nagercoil",
    canonical: "Nagercoil",
    aliases: ["நாகர்கோவில்", "नागरकोविल"],
    codes: ["NCJ"],
    spoken: { ta: "நாகர்கோவில்", hi: "नागरकोविल", en: "Nagercoil" },
  },
  {
    id: "kanyakumari",
    canonical: "Kanyakumari",
    aliases: ["Kanniyakumari", "Cape Comorin", "கன்னியாகுமரி", "कन्याकुमारी"],
    codes: ["CAPE"],
    spoken: { ta: "கன்னியாகுமரி", hi: "कन्याकुमारी", en: "Kanyakumari" },
  },

  // Western Tamil Nadu & Kerala
  {
    id: "salem",
    canonical: "Salem",
    aliases: ["சேலம்", "सेलम"],
    codes: ["SA"],
    spoken: { ta: "சேலம்", hi: "सेलम", en: "Salem" },
  },
  {
    id: "erode",
    canonical: "Erode",
    aliases: ["ஈரோடு", "ईरोड"],
    codes: ["ED"],
    spoken: { ta: "ஈரோடு", hi: "ईरोड", en: "Erode" },
  },
  {
    id: "tiruppur",
    canonical: "Tiruppur",
    aliases: ["Tirupur", "திருப்பூர்", "तिरुप्पुर"],
    codes: ["TUP"],
    spoken: { ta: "திருப்பூர்", hi: "तिरुप्पुर", en: "Tiruppur" },
  },
  {
    id: "coimbatore",
    canonical: "Coimbatore",
    aliases: ["Kovai", "கோயம்புத்தூர்", "கோவை", "कोयम्बटूर"],
    codes: ["CBE"],
    spoken: { ta: "கோயம்புத்தூர்", hi: "कोयम्बटूर", en: "Coimbatore" },
  },
  {
    id: "karur",
    canonical: "Karur",
    aliases: ["கரூர்", "करूर"],
    codes: ["KRR"],
    spoken: { ta: "கரூர்", hi: "करूर", en: "Karur" },
  },
  {
    id: "palakkad",
    canonical: "Palakkad",
    aliases: ["Palghat", "பாலக்காடு", "पलक्कड़"],
    codes: ["PGT"],
    spoken: { ta: "பாலக்காடு", hi: "पलक्कड़", en: "Palakkad" },
  },
  {
    id: "shoranur",
    canonical: "Shoranur",
    aliases: ["Shornur", "ஷோரனூர்", "शोरनूर"],
    codes: ["SRR"],
    spoken: { ta: "ஷோரனூர்", hi: "शोरनूर", en: "Shoranur" },
  },
  {
    id: "thrissur",
    canonical: "Thrissur",
    aliases: ["Trichur", "திருச்சூர்", "त्रिशूर"],
    codes: ["TCR"],
    spoken: { ta: "திருச்சூர்", hi: "त्रिशूर", en: "Thrissur" },
  },
  {
    id: "ernakulam-junction",
    canonical: "Ernakulam Junction",
    aliases: ["Ernakulam South", "Ernakulam Jn", "எர்ணாகுளம் ஜங்ஷன்", "एर्नाकुलम जंक्शन"],
    codes: ["ERS"],
    spoken: { ta: "எர்ணாகுளம் ஜங்ஷன்", hi: "एर्नाकुलम जंक्शन", en: "Ernakulam Junction" },
  },
  {
    id: "ernakulam-town",
    canonical: "Ernakulam Town",
    aliases: ["Ernakulam North", "எர்ணாகுளம் டவுன்", "एर्नाकुलम टाउन"],
    codes: ["ERN"],
    spoken: { ta: "எர்ணாகுளம் டவுன்", hi: "एर्नाकुलम टाउन", en: "Ernakulam Town" },
  },
  {
    id: "kottayam",
    canonical: "Kottayam",
    aliases: ["கோட்டயம்", "कोट्टायम"],
    codes: ["KTYM"],
    spoken: { ta: "கோட்டயம்", hi: "कोट्टायम", en: "Kottayam" },
  },
  {
    id: "alappuzha",
    canonical: "Alappuzha",
    aliases: ["Alleppey", "ஆலப்புழா", "अलप्पुझा"],
    codes: ["ALLP"],
    spoken: { ta: "ஆலப்புழா", hi: "अलप्पुझा", en: "Alappuzha" },
  },
  {
    id: "kollam",
    canonical: "Kollam",
    aliases: ["Quilon", "கொல்லம்", "कोल्लम"],
    codes: ["QLN"],
    spoken: { ta: "கொல்லம்", hi: "कोल्लम", en: "Kollam" },
  },
  {
    id: "thiruvananthapuram-central",
    canonical: "Thiruvananthapuram Central",
    aliases: [
      "Thiruvananthapuram",
      "Trivandrum",
      "Trivandrum Central",
      "திருவனந்தபுரம் சென்ட்ரல்",
      "திருவனந்தபுரம்",
      "तिरुवनंतपुरम सेंट्रल",
      "तिरुवनंतपुरम",
    ],
    codes: ["TVC"],
    spoken: {
      ta: "திருவனந்தபுரம் சென்ட்ரல்",
      hi: "तिरुवनंतपुरम सेंट्रल",
      en: "Thiruvananthapuram Central",
    },
  },
  {
    id: "kozhikode",
    canonical: "Kozhikode",
    aliases: ["Calicut", "கோழிக்கோடு", "कोझिकोड"],
    codes: ["CLT"],
    spoken: { ta: "கோழிக்கோடு", hi: "कोझिकोड", en: "Kozhikode" },
  },
  {
    id: "mangaluru-central",
    canonical: "Mangaluru Central",
    aliases: ["Mangalore Central", "மங்களூரு சென்ட்ரல்", "मंगलुरु सेंट्रल"],
    codes: ["MAQ"],
    spoken: { ta: "மங்களூரு சென்ட்ரல்", hi: "मंगलुरु सेंट्रल", en: "Mangaluru Central" },
  },

  // Karnataka, Andhra Pradesh & Telangana
  {
    id: "ksr-bengaluru",
    canonical: "KSR Bengaluru",
    aliases: [
      "Krantivira Sangolli Rayanna Bengaluru",
      "Bengaluru City",
      "Bengaluru",
      "Bangalore City",
      "Bangalore",
      "கே எஸ் ஆர் பெங்களூரு",
      "பெங்களூரு",
      "के एस आर बेंगलुरु",
      "बेंगलुरु",
    ],
    codes: ["SBC"],
    spoken: { ta: "கே எஸ் ஆர் பெங்களூரு", hi: "के एस आर बेंगलुरु", en: "K S R Bengaluru" },
  },
  {
    id: "yesvantpur",
    canonical: "Yesvantpur",
    aliases: ["Yeshwantpur", "யஸ்வந்த்பூர்", "यशवंतपुर"],
    codes: ["YPR"],
    spoken: { ta: "யஸ்வந்த்பூர்", hi: "यशवंतपुर", en: "Yesvantpur" },
  },
  {
    id: "mysuru",
    canonical: "Mysuru",
    aliases: ["Mysore", "மைசூரு", "मैसूरु"],
    codes: ["MYS"],
    spoken: { ta: "மைசூரு", hi: "मैसूरु", en: "Mysuru" },
  },
  {
    id: "hubballi",
    canonical: "Hubballi",
    aliases: ["Hubli", "ஹூப்பள்ளி", "हुब्बल्लि"],
    codes: ["UBL"],
    spoken: { ta: "ஹூப்பள்ளி", hi: "हुब्बल्लि", en: "Hubballi" },
  },
  {
    id: "tirupati",
    canonical: "Tirupati",
    aliases: ["திருப்பதி", "तिरुपति"],
    codes: ["TPTY"],
    spoken: { ta: "திருப்பதி", hi: "तिरुपति", en: "Tirupati" },
  },
  {
    id: "renigunta",
    canonical: "Renigunta",
    aliases: ["ரேணிகுண்டா", "रेणिगुंटा"],
    codes: ["RU"],
    spoken: { ta: "ரேணிகுண்டா", hi: "रेणिगुंटा", en: "Renigunta" },
  },
  {
    id: "vijayawada",
    canonical: "Vijayawada",
    aliases: ["Bezwada", "விஜயவாடா", "विजयवाड़ा"],
    codes: ["BZA"],
    spoken: { ta: "விஜயவாடா", hi: "विजयवाड़ा", en: "Vijayawada" },
  },
  {
    id: "visakhapatnam",
    canonical: "Visakhapatnam",
    aliases: ["Vizag", "Waltair", "விசாகப்பட்டினம்", "विशाखापत्तनम"],
    codes: ["VSKP"],
    spoken: { ta: "விசாகப்பட்டினம்", hi: "विशाखापत्तनम", en: "Visakhapatnam" },
  },
  {
    id: "secunderabad",
    canonical: "Secunderabad",
    aliases: ["செகந்திராபாத்", "सिकंदराबाद"],
    codes: ["SC"],
    spoken: { ta: "செகந்திராபாத்", hi: "सिकंदराबाद", en: "Secunderabad" },
  },
  {
    id: "hyderabad-deccan",
    canonical: "Hyderabad Deccan",
    aliases: ["Hyderabad Nampally", "ஹைதராபாத் டெக்கான்", "हैदराबाद डेक्कन"],
    codes: ["HYB"],
    spoken: { ta: "ஹைதராபாத் டெக்கான்", hi: "हैदराबाद डेक्कन", en: "Hyderabad Deccan" },
  },
  {
    id: "kacheguda",
    canonical: "Kacheguda",
    aliases: ["Kachiguda", "காச்சிகுடா", "काचेगुडा"],
    codes: ["KCG"],
    spoken: { ta: "காச்சிகுடா", hi: "काचेगुडा", en: "Kacheguda" },
  },

  // West, Central, North & East India
  {
    id: "mumbai-csmt",
    canonical: "Chhatrapati Shivaji Maharaj Terminus",
    aliases: [
      "Mumbai CSMT",
      "Mumbai CSTM",
      "Bombay VT",
      "சத்ரபதி சிவாஜி மகாராஜ் டெர்மினஸ்",
      "छत्रपति शिवाजी महाराज टर्मिनस",
    ],
    codes: ["CSMT", "CSTM"],
    spoken: {
      ta: "சத்ரபதி சிவாஜி மகாராஜ் டெர்மினஸ்",
      hi: "छत्रपति शिवाजी महाराज टर्मिनस",
      en: "Chhatrapati Shivaji Maharaj Terminus",
    },
  },
  {
    id: "lokmanya-tilak-terminus",
    canonical: "Lokmanya Tilak Terminus",
    aliases: ["Mumbai LTT", "லோகமான்ய திலக் டெர்மினஸ்", "लोकमान्य तिलक टर्मिनस"],
    codes: ["LTT"],
    spoken: {
      ta: "லோகமான்ய திலக் டெர்மினஸ்",
      hi: "लोकमान्य तिलक टर्मिनस",
      en: "Lokmanya Tilak Terminus",
    },
  },
  {
    id: "mumbai-central",
    canonical: "Mumbai Central",
    aliases: ["Bombay Central", "மும்பை சென்ட்ரல்", "मुंबई सेंट्रल"],
    codes: ["MMCT", "BCT"],
    spoken: { ta: "மும்பை சென்ட்ரல்", hi: "मुंबई सेंट्रल", en: "Mumbai Central" },
  },
  {
    id: "dadar",
    canonical: "Dadar",
    aliases: ["தாதர்", "दादर"],
    codes: ["DR", "DDR"],
    spoken: { ta: "தாதர்", hi: "दादर", en: "Dadar" },
  },
  {
    id: "pune",
    canonical: "Pune",
    aliases: ["Poona", "புனே", "पुणे"],
    codes: ["PUNE"],
    spoken: { ta: "புனே", hi: "पुणे", en: "Pune" },
  },
  {
    id: "nagpur",
    canonical: "Nagpur",
    aliases: ["நாக்பூர்", "नागपुर"],
    codes: ["NGP"],
    spoken: { ta: "நாக்பூர்", hi: "नागपुर", en: "Nagpur" },
  },
  {
    id: "ahmedabad",
    canonical: "Ahmedabad",
    aliases: ["அகமதாபாத்", "अहमदाबाद"],
    codes: ["ADI"],
    spoken: { ta: "அகமதாபாத்", hi: "अहमदाबाद", en: "Ahmedabad" },
  },
  {
    id: "surat",
    canonical: "Surat",
    aliases: ["சூரத்", "सूरत"],
    codes: ["ST"],
    spoken: { ta: "சூரத்", hi: "सूरत", en: "Surat" },
  },
  {
    id: "vadodara",
    canonical: "Vadodara",
    aliases: ["Baroda", "வதோதரா", "वडोदरा"],
    codes: ["BRC"],
    spoken: { ta: "வதோதரா", hi: "वडोदरा", en: "Vadodara" },
  },
  {
    id: "bhopal",
    canonical: "Bhopal",
    aliases: ["போபால்", "भोपाल"],
    codes: ["BPL"],
    spoken: { ta: "போபால்", hi: "भोपाल", en: "Bhopal" },
  },
  {
    id: "rani-kamalapati",
    canonical: "Rani Kamalapati",
    aliases: ["Habibganj", "ராணி கமலாபதி", "रानी कमलापति"],
    codes: ["RKMP"],
    spoken: { ta: "ராணி கமலாபதி", hi: "रानी कमलापति", en: "Rani Kamalapati" },
  },
  {
    id: "new-delhi",
    canonical: "New Delhi",
    aliases: ["புது தில்லி", "புது டெல்லி", "नई दिल्ली"],
    codes: ["NDLS"],
    spoken: { ta: "புது தில்லி", hi: "नई दिल्ली", en: "New Delhi" },
  },
  {
    id: "hazrat-nizamuddin",
    canonical: "Hazrat Nizamuddin",
    aliases: ["Nizamuddin", "ஹஸ்ரத் நிஜாமுதீன்", "हज़रत निज़ामुद्दीन"],
    codes: ["NZM"],
    spoken: { ta: "ஹஸ்ரத் நிஜாமுதீன்", hi: "हज़रत निज़ामुद्दीन", en: "Hazrat Nizamuddin" },
  },
  {
    id: "anand-vihar-terminal",
    canonical: "Anand Vihar Terminal",
    aliases: ["Anand Vihar", "ஆனந்த் விஹார் டெர்மினல்", "आनंद विहार टर्मिनल"],
    codes: ["ANVT"],
    spoken: { ta: "ஆனந்த் விஹார் டெர்மினல்", hi: "आनंद विहार टर्मिनल", en: "Anand Vihar Terminal" },
  },
  {
    id: "agra-cantt",
    canonical: "Agra Cantt",
    aliases: ["Agra Cantt.", "Agra Cantonment", "ஆக்ரா கன்டோன்மென்ட்", "आगरा कैंटोनमेंट"],
    codes: ["AGC"],
    spoken: { ta: "ஆக்ரா கன்டோன்மென்ட்", hi: "आगरा कैंटोनमेंट", en: "Agra Cantonment" },
  },
  {
    id: "jaipur",
    canonical: "Jaipur",
    aliases: ["ஜெய்ப்பூர்", "जयपुर"],
    codes: ["JP"],
    spoken: { ta: "ஜெய்ப்பூர்", hi: "जयपुर", en: "Jaipur" },
  },
  {
    id: "lucknow",
    canonical: "Lucknow",
    aliases: ["Lucknow Charbagh", "லக்னோ", "लखनऊ"],
    codes: ["LKO"],
    spoken: { ta: "லக்னோ", hi: "लखनऊ", en: "Lucknow" },
  },
  {
    id: "kanpur-central",
    canonical: "Kanpur Central",
    aliases: ["Cawnpore Central", "கான்பூர் சென்ட்ரல்", "कानपुर सेंट्रल"],
    codes: ["CNB"],
    spoken: { ta: "கான்பூர் சென்ட்ரல்", hi: "कानपुर सेंट्रल", en: "Kanpur Central" },
  },
  {
    id: "prayagraj",
    canonical: "Prayagraj",
    aliases: ["Allahabad", "பிரயாக்ராஜ்", "प्रयागराज"],
    codes: ["PRYJ"],
    spoken: { ta: "பிரயாக்ராஜ்", hi: "प्रयागराज", en: "Prayagraj" },
  },
  {
    id: "varanasi",
    canonical: "Varanasi",
    aliases: ["Benares", "Banaras", "வாரணாசி", "वाराणसी"],
    codes: ["BSB"],
    spoken: { ta: "வாரணாசி", hi: "वाराणसी", en: "Varanasi" },
  },
  {
    id: "ddu-junction",
    canonical: "Pt. Deen Dayal Upadhyaya Jn",
    aliases: [
      "Pt. Deen Dayal Upadhyaya Junction",
      "Deen Dayal Upadhyaya Junction",
      "Deen Dayal Upadhyaya",
      "Mughalsarai",
      "பண்டிட் தீன் தயாள் உபாத்யாயா ஜங்ஷன்",
      "पंडित दीन दयाल उपाध्याय जंक्शन",
    ],
    codes: ["DDU"],
    spoken: {
      ta: "பண்டிட் தீன் தயாள் உபாத்யாயா ஜங்ஷன்",
      hi: "पंडित दीन दयाल उपाध्याय जंक्शन",
      en: "Pandit Deen Dayal Upadhyaya Junction",
    },
  },
  {
    id: "patna",
    canonical: "Patna",
    aliases: ["பாட்னா", "पटना"],
    codes: ["PNBE"],
    spoken: { ta: "பாட்னா", hi: "पटना", en: "Patna" },
  },
  {
    id: "howrah",
    canonical: "Howrah",
    aliases: ["ஹவுரா", "हावड़ा"],
    codes: ["HWH"],
    spoken: { ta: "ஹவுரா", hi: "हावड़ा", en: "Howrah" },
  },
  {
    id: "sealdah",
    canonical: "Sealdah",
    aliases: ["சியால்டா", "सियालदह"],
    codes: ["SDAH"],
    spoken: { ta: "சியால்டா", hi: "सियालदह", en: "Sealdah" },
  },
  {
    id: "bhubaneswar",
    canonical: "Bhubaneswar",
    aliases: ["Bhubaneshwar", "புவனேஸ்வர்", "भुवनेश्वर"],
    codes: ["BBS"],
    spoken: { ta: "புவனேஸ்வர்", hi: "भुवनेश्वर", en: "Bhubaneswar" },
  },
  {
    id: "puri",
    canonical: "Puri",
    aliases: ["பூரி", "पुरी"],
    codes: ["PURI"],
    spoken: { ta: "பூரி", hi: "पुरी", en: "Puri" },
  },
  {
    id: "guwahati",
    canonical: "Guwahati",
    aliases: ["Gauhati", "குவஹாத்தி", "गुवाहाटी"],
    codes: ["GHY"],
    spoken: { ta: "குவஹாத்தி", hi: "गुवाहाटी", en: "Guwahati" },
  },
  {
    id: "chandigarh",
    canonical: "Chandigarh",
    aliases: ["சண்டிகர்", "चंडीगढ़"],
    codes: ["CDG"],
    spoken: { ta: "சண்டிகர்", hi: "चंडीगढ़", en: "Chandigarh" },
  },
  {
    id: "amritsar",
    canonical: "Amritsar",
    aliases: ["அமிர்தசரஸ்", "अमृतसर"],
    codes: ["ASR"],
    spoken: { ta: "அமிர்தசரஸ்", hi: "अमृतसर", en: "Amritsar" },
  },
  {
    id: "jammu-tawi",
    canonical: "Jammu Tawi",
    aliases: ["ஜம்மு தாவி", "जम्मू तवी"],
    codes: ["JAT"],
    spoken: { ta: "ஜம்மு தாவி", hi: "जम्मू तवी", en: "Jammu Tawi" },
  },
];

const SUFFIX_EXPANSIONS: Record<
  "junction" | "cantonment" | "station" | "road",
  Record<Language, string>
> = {
  junction: { ta: "ஜங்ஷன்", hi: "जंक्शन", en: "Junction" },
  cantonment: { ta: "கன்டோன்மென்ட்", hi: "कैंटोनमेंट", en: "Cantonment" },
  station: { ta: "நிலையம்", hi: "स्टेशन", en: "Station" },
  road: { ta: "ரோடு", hi: "रोड", en: "Road" },
};

const EXACT_ALIAS_LOOKUP = new Map<string, StationPronunciationEntry>();
const EXACT_CODE_LOOKUP = new Map<string, StationPronunciationEntry>();

const BARE_CITY_TERMS_WITH_SPECIFIC_TERMINAL = new Set([
  "bengaluru",
  "bangalore",
  "பெங்களூரு",
  "बेंगलुरु",
  "thiruvananthapuram",
  "trivandrum",
  "திருவனந்தபுரம்",
  "तिरुवनंतपुरम",
]);

const TERMINAL_QUALIFIER_FOLLOWER_RE =
  /^\s*(?:Cantt\.?|Cantonment|Junction|Jn\.?|Jnc\.?|East|West|North|South|Town|Road|Rd\.?|Pettah|City|Fort|Express|Mail|Superfast)\b/i;

interface SentenceTerm {
  term: string;
  termLower: string;
  spoken: Record<Language, string>;
  guardBareCityFollower: boolean;
}

const SENTENCE_TERMS: SentenceTerm[] = [];

for (const entry of INDIAN_STATION_PRONUNCIATIONS) {
  const names = [entry.canonical, ...entry.aliases];
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    EXACT_ALIAS_LOOKUP.set(key, entry);
    SENTENCE_TERMS.push({
      term: name.trim(),
      termLower: key,
      spoken: entry.spoken,
      guardBareCityFollower: BARE_CITY_TERMS_WITH_SPECIFIC_TERMINAL.has(key),
    });
  }
  for (const code of entry.codes ?? []) {
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode) EXACT_CODE_LOOKUP.set(cleanCode, entry);
  }
}

// Longest aliases first so specific terminals match before broader city names
SENTENCE_TERMS.sort((a, b) => b.term.length - a.term.length);

export function languageFromCode(languageCode: string): Language {
  const normalized = normalizeLanguageTag(languageCode);
  if (normalized === "ta" || normalized.startsWith("ta-")) return "ta";
  if (normalized === "hi" || normalized.startsWith("hi-")) return "hi";
  return "en";
}

const TAMIL_CHENNAI_STATION_RE = /\bChennai(?:யில்)?\s+நிலையத்தில்(?=\s|$|[,.;:!?])/gi;
const TAMIL_CHENNAI_TTS_RE = /\bChennai\b(?!யில்)/gi;

/**
 * Replaces standalone `Chennai` with `Chennaiயில்` for Tamil TTS playback only,
 * removing redundant `நிலையத்தில்` immediately after `Chennai` (e.g.
 * `Chennai நிலையத்தில் இருந்து` -> `Chennaiயில் இருந்து`).
 * Idempotent so already-normalized `Chennaiயில்` is never double-suffixed.
 */
export function applyTamilChennaiTtsReplacement(text: string): string {
  return text
    .replace(TAMIL_CHENNAI_STATION_RE, "Chennaiயில்")
    .replace(TAMIL_CHENNAI_TTS_RE, "Chennaiயில்");
}

function normalizeWhitespace(value: string): string {
  return value.replace(/[ \t]{2,}/g, " ").trim();
}

function stripTrailingRailwaySuffix(raw: string): {
  base: string;
  suffixKey: keyof typeof SUFFIX_EXPANSIONS | null;
} {
  const trimmed = normalizeWhitespace(raw);
  const match = trimmed.match(
    /^(.*?)\s+(?:(Jn\.?|Jnc\.?|Junction)|(Cantt\.?|Cantonment)|(Stn\.?)|(Rd\.?))$/i,
  );
  if (!match || !match[1]) {
    return { base: trimmed, suffixKey: null };
  }
  if (match[2]) return { base: match[1].trim(), suffixKey: "junction" };
  if (match[3]) return { base: match[1].trim(), suffixKey: "cantonment" };
  if (match[4]) return { base: match[1].trim(), suffixKey: "station" };
  if (match[5]) return { base: match[1].trim(), suffixKey: "road" };
  return { base: trimmed, suffixKey: null };
}

/**
 * Expands only unambiguous trailing/standalone railway suffixes (Jn, Cantt, Stn, Rd).
 * Ambiguous tokens such as T, St., Dr., S, or MS are intentionally NOT altered on unknown stations.
 */
function expandUnambiguousRailwaySuffixes(value: string, lang: Language): string {
  return value
    .replace(/\b(?:Jn|Jnc)\.?(?=\s|$|[,.;:।])/gi, SUFFIX_EXPANSIONS.junction[lang])
    .replace(/\bCantt\.?(?=\s|$|[,.;:।])/gi, SUFFIX_EXPANSIONS.cantonment[lang])
    .replace(/\bStn\.?(?=\s|$|[,.;:।])/gi, SUFFIX_EXPANSIONS.station[lang])
    .replace(/\bRd\.?(?=\s|$|[,.;:।])/gi, SUFFIX_EXPANSIONS.road[lang]);
}

function applyTamilFromSuffix(tamilStation: string): string {
  const trimmed = tamilStation.trim();
  if (!trimmed) return "";
  if (trimmed === "திண்டுக்கல்") return "திண்டுக்கல்லில் இருந்து";
  if (!/[\u0B80-\u0BFF]/.test(trimmed)) {
    return `${trimmed} நிலையத்தில் இருந்து`;
  }
  if (trimmed.endsWith("ம்")) {
    return `${trimmed.slice(0, -1)}த்தில் இருந்து`;
  }
  if (/[ிீை]$/.test(trimmed)) {
    return `${trimmed}யில் இருந்து`;
  }
  if (trimmed.endsWith("ு")) {
    return `${trimmed.slice(0, -1)}ில் இருந்து`;
  }
  if (trimmed.endsWith("்")) {
    return `${trimmed.slice(0, -1)}ில் இருந்து`;
  }
  return `${trimmed}ல் இருந்து`;
}

export function lookupStationPronunciation(
  rawStation: string,
): StationPronunciationEntry | undefined {
  const cleaned = normalizeWhitespace(rawStation);
  if (!cleaned) return undefined;

  const exact = EXACT_ALIAS_LOOKUP.get(cleaned.toLowerCase());
  if (exact) return exact;

  // Match official uppercase codes only when input is purely the code token
  if (/^[A-Za-z]{2,5}$/.test(cleaned)) {
    const byCode = EXACT_CODE_LOOKUP.get(cleaned.toUpperCase());
    if (byCode) return byCode;
  }

  return undefined;
}

/**
 * Returns the spoken pronunciation form for a station name in the target language.
 * Falls back conservatively (safe suffix expansion only) for unrecognized/custom stations.
 */
export function prepareStationForSpeech(rawStation: string, lang: Language): string {
  const cleaned = normalizeWhitespace(rawStation);
  if (!cleaned) return "";

  const direct = lookupStationPronunciation(cleaned);
  if (direct) {
    return direct.spoken[lang];
  }

  const { base, suffixKey } = stripTrailingRailwaySuffix(cleaned);
  if (suffixKey) {
    const baseEntry = lookupStationPronunciation(base);
    if (baseEntry && !BARE_CITY_TERMS_WITH_SPECIFIC_TERMINAL.has(base.toLowerCase())) {
      const baseSpoken = baseEntry.spoken[lang];
      const suffixSpoken = SUFFIX_EXPANSIONS[suffixKey][lang];
      return baseSpoken.toLowerCase().endsWith(suffixSpoken.toLowerCase())
        ? baseSpoken
        : `${baseSpoken} ${suffixSpoken}`;
    }
  }

  const expanded = normalizeWhitespace(expandUnambiguousRailwaySuffixes(cleaned, lang));
  return lang === "ta" ? applyTamilChennaiTtsReplacement(expanded) : expanded;
}

function isSentenceBoundaryChar(char: string | undefined): boolean {
  if (!char) return true;
  return /[\s,.;:!?()[\]{}"'/\-–—।]/.test(char);
}

/**
 * Normalizes station names and unambiguous railway suffixes inside an announcement utterance
 * before TTS cache-key calculation, request deduplication, or speech synthesis.
 * Never alters visible UI or script state.
 */
export function prepareSpeechTextForTts(text: string, languageCode: string): string {
  const lang = languageFromCode(languageCode);
  let output = normalizeWhitespace(text);
  if (!output) return "";

  // 1. In Tamil announcements, normalize untransliterated "<Station> நிலையத்தில் இருந்து"
  // generated by template fallback into natural inflected Tamil when station is in dictionary.
  if (lang === "ta") {
    output = output.replace(
      /([A-Za-z][A-Za-z.\s]{1,50}?)\s+நிலையத்தில் இருந்து/g,
      (_match, rawName: string) => {
        const spoken = prepareStationForSpeech(rawName, "ta");
        if (/^Chennaiயில்$/i.test(spoken)) {
          return "Chennaiயில் இருந்து";
        }
        if (/[\u0B80-\u0BFF]/.test(spoken) && !/\bChennaiயில்/i.test(spoken)) {
          return applyTamilFromSuffix(spoken);
        }
        return `${spoken} நிலையத்தில் இருந்து`;
      },
    );
  }

  // 2. Replace recognized dictionary station terms (exact canonical & aliases) at clean boundaries.
  // Skip replacing a term with itself so Tamil/Hindi phrases remain stable across passes.
  const lowerSnapshot = () => output.toLowerCase();
  for (const item of SENTENCE_TERMS) {
    const replacement = item.spoken[lang];
    if (!replacement) continue;

    let searchStart = 0;
    let currentLower = lowerSnapshot();

    while (searchStart < currentLower.length) {
      const idx = currentLower.indexOf(item.termLower, searchStart);
      if (idx === -1) break;

      const before = idx > 0 ? output[idx - 1] : undefined;
      const after = output[idx + item.term.length];

      if (isSentenceBoundaryChar(before) && isSentenceBoundaryChar(after)) {
        const trailing = output.slice(idx + item.term.length);
        if (item.guardBareCityFollower && TERMINAL_QUALIFIER_FOLLOWER_RE.test(trailing)) {
          searchStart = idx + item.term.length;
          continue;
        }
        const matchedSlice = output.slice(idx, idx + item.term.length);
        if (matchedSlice !== replacement) {
          output = output.slice(0, idx) + replacement + output.slice(idx + item.term.length);
          currentLower = lowerSnapshot();
          searchStart = idx + replacement.length;
          continue;
        }
      }
      searchStart = idx + item.term.length;
    }
  }

  // 3. Expand only unambiguous trailing/standalone railway suffixes (Jn, Cantt, Stn, Rd)
  output = expandUnambiguousRailwaySuffixes(output, lang);

  // 4. Clean Tamil inflection if alias replacement inside "<Station> நிலையத்தில் இருந்து"
  // happened outside step 1 (e.g. mixed script edge case) and deduplicate doubled suffixes
  if (lang === "ta") {
    output = output.replace(/\bஜங்ஷன் ஜங்ஷன்/g, "ஜங்ஷன்");
    output = applyTamilChennaiTtsReplacement(output);
  } else if (lang === "hi") {
    output = output.replace(/जंक्शन जंक्शन/g, "जंक्शन");
  } else {
    output = output.replace(/\bJunction Junction\b/gi, "Junction");
  }

  return normalizeWhitespace(output);
}
