// Small Indian-first food table. Values are APPROXIMATE per 100 g (USDA/IFCT-style
// rough figures written for this project), not verified lab data. `verified: false` says so.
// Row: [id, name, aliases, [kcal, carbs, fat, protein, sodium_mg, sugar], servings(grams; first = default)]
const ROWS = [
  ['roti', 'Roti / Chapati', ['roti', 'chapati', 'phulka', 'chapatti'], [297, 50, 4.5, 9, 150, 1], { piece: 40 }],
  ['paratha', 'Plain Paratha', ['paratha', 'parantha', 'plain paratha'], [326, 42, 15, 7, 350, 1], { piece: 60 }],
  ['aloo-paratha', 'Aloo Paratha', ['aloo paratha', 'aloo parantha', 'alu paratha', 'alu parantha'], [300, 40, 12, 6, 400, 1], { piece: 80 }],
  ['paneer-paratha', 'Paneer Paratha', ['paneer paratha', 'paneer parantha'], [310, 36, 14, 10, 380, 1], { piece: 80 }],
  ['thepla', 'Thepla', ['thepla'], [300, 42, 11, 8, 400, 2], { piece: 40 }],
  ['rice', 'Rice (cooked)', ['rice', 'chawal', 'bhaat', 'steamed rice'], [130, 28, 0.3, 2.7, 1, 0.1], { katori: 150, plate: 250 }],
  ['dal', 'Dal (tadka)', ['dal', 'daal', 'dal tadka', 'toor dal', 'moong dal'], [105, 14, 3.5, 6, 220, 1.5], { katori: 180 }],
  ['rajma', 'Rajma curry', ['rajma'], [115, 17, 3, 6.5, 250, 2], { katori: 180 }],
  ['chole', 'Chole', ['chole', 'chana masala', 'chhole'], [140, 20, 4.5, 7, 300, 3], { katori: 180 }],
  ['khichdi', 'Khichdi', ['khichdi', 'khichri'], [120, 19, 3, 4.5, 250, 1], { katori: 200 }],
  ['paneer', 'Paneer', ['paneer', 'cottage cheese'], [265, 3.6, 20, 18, 22, 2.5], { katori: 100, piece: 25 }],
  ['paneer-bhurji', 'Paneer Bhurji', ['paneer bhurji'], [190, 5, 14, 11, 300, 3], { katori: 150 }],
  ['palak-paneer', 'Palak Paneer', ['palak paneer'], [120, 5, 8, 6.5, 280, 2], { katori: 180 }],
  ['paneer-tikka', 'Paneer Tikka', ['paneer tikka'], [200, 6, 14, 14, 400, 2], { piece: 25 }],
  ['aloo-sabzi', 'Aloo Sabzi', ['aloo sabzi', 'aloo ki sabzi', 'aloo gobi', 'potato curry'], [95, 15, 3.5, 2, 250, 1.5], { katori: 150 }],
  ['bhindi', 'Bhindi Sabzi', ['bhindi', 'bhindi sabzi', 'okra'], [80, 7, 5, 2, 200, 2], { katori: 150 }],
  ['sabzi', 'Mixed Veg Sabzi', ['sabzi', 'sabji', 'mixed veg', 'vegetable curry'], [70, 8, 3.5, 2, 220, 3], { katori: 150 }],
  ['chicken-curry', 'Chicken Curry', ['chicken curry', 'chicken masala'], [140, 4, 8, 13, 350, 2], { katori: 180 }],
  ['chicken-breast', 'Chicken Breast (grilled)', ['chicken breast', 'grilled chicken'], [165, 0, 3.6, 31, 74, 0], { piece: 120 }],
  ['biryani', 'Chicken Biryani', ['biryani', 'chicken biryani'], [165, 20, 6, 8, 400, 1], { plate: 300, katori: 200 }],
  ['fish-curry', 'Fish Curry', ['fish curry', 'machli', 'fish'], [120, 3, 7, 12, 330, 1], { katori: 180 }],
  ['egg', 'Egg (boiled)', ['egg', 'anda', 'ande', 'boiled egg', 'ubla anda'], [155, 1.1, 11, 13, 124, 1.1], { piece: 50 }],
  ['omelette', 'Omelette', ['omelette', 'omelet'], [154, 0.6, 12, 11, 300, 0.6], { piece: 60 }],
  ['dosa', 'Plain Dosa', ['dosa', 'plain dosa'], [168, 29, 3.7, 3.9, 300, 1], { piece: 80 }],
  ['idli', 'Idli', ['idli'], [130, 27, 0.4, 4, 250, 0.5], { piece: 40 }],
  ['sambar', 'Sambar', ['sambar', 'sambhar'], [50, 7, 1.5, 3, 300, 2], { katori: 180 }],
  ['poha', 'Poha', ['poha'], [130, 25, 3, 2.5, 280, 1], { plate: 200, katori: 150 }],
  ['upma', 'Upma', ['upma'], [140, 22, 4.5, 3.5, 300, 1], { katori: 180 }],
  ['oats', 'Oats (dry)', ['oats', 'oatmeal'], [389, 66, 7, 17, 2, 1], { katori: 40 }],
  ['bread', 'Bread slice', ['bread', 'toast'], [265, 49, 3.2, 9, 491, 5], { piece: 28 }],
  ['milk', 'Milk (toned)', ['milk', 'doodh', 'toned milk', 'dudh'], [58, 4.8, 3, 3.1, 44, 4.8], { glass: 250, cup: 150 }],
  ['curd', 'Curd / Dahi', ['curd', 'dahi', 'yogurt', 'yoghurt'], [61, 4.7, 3.3, 3.5, 46, 4.7], { katori: 100 }],
  ['chaas', 'Chaas / Buttermilk', ['chaas', 'buttermilk', 'chhach'], [15, 1.2, 0.5, 0.9, 100, 1.2], { glass: 250 }],
  ['lassi', 'Sweet Lassi', ['lassi', 'meethi lassi'], [90, 14, 2.5, 3, 50, 12], { glass: 250 }],
  ['chai', 'Chai (milk, sugar)', ['chai', 'tea', 'doodh wali chai'], [50, 7, 1.6, 1.4, 20, 6.5], { cup: 150 }],
  ['coconut-water', 'Coconut Water', ['coconut water', 'nariyal pani'], [19, 3.7, 0.2, 0.7, 105, 2.6], { glass: 250 }],
  ['banana', 'Banana', ['banana', 'kela'], [89, 23, 0.3, 1.1, 1, 12], { piece: 100 }],
  ['apple', 'Apple', ['apple', 'seb'], [52, 14, 0.2, 0.3, 1, 10], { piece: 150 }],
  ['mango', 'Mango', ['mango', 'aam'], [60, 15, 0.4, 0.8, 1, 14], { piece: 200 }],
  ['almonds', 'Almonds', ['almonds', 'badam'], [579, 22, 50, 21, 1, 4], { handful: 28 }],
  ['peanut-butter', 'Peanut Butter', ['peanut butter'], [588, 20, 50, 25, 400, 9], { tbsp: 16 }],
  ['whey', 'Whey Protein', ['whey', 'whey protein', 'protein powder', 'protein shake'], [400, 8, 6, 78, 300, 4], { scoop: 30 }],
  ['samosa', 'Samosa', ['samosa'], [262, 24, 17, 4, 420, 1], { piece: 60 }],
  ['pakora', 'Pakora', ['pakora', 'pakoda', 'bhajiya'], [280, 25, 18, 6, 450, 1], { handful: 60 }],
  ['vada-pav', 'Vada Pav', ['vada pav', 'vadapav'], [290, 36, 13, 6, 500, 3], { piece: 120 }],
  ['gulab-jamun', 'Gulab Jamun', ['gulab jamun'], [300, 45, 12, 5, 80, 35], { piece: 40 }],
  ['butter', 'Butter', ['butter', 'makhan'], [717, 0.1, 81, 0.9, 11, 0.1], { tbsp: 14 }],
  ['ghee', 'Ghee', ['ghee'], [900, 0, 100, 0, 0, 0], { tsp: 5, tbsp: 14 }],
  ['sugar', 'Sugar', ['sugar', 'cheeni'], [387, 100, 0, 0, 1, 100], { tsp: 4 }],
  ['ketchup', 'Ketchup', ['ketchup', 'sauce'], [100, 25, 0.1, 1.2, 1100, 22], { tbsp: 17 }],
  // Moved here from the coach's own table, so this file is the one list of foods for the whole app.
  ['puri', 'Puri', ['puri', 'poori'], [333.3, 40.0, 16.7, 6.7, 250, 1], { piece: 30 }],
  ['coffee', 'Coffee (milk, sugar)', ['coffee'], [60.0, 8.0, 2.0, 2.0, 25, 6], { cup: 150 }],
  ['masala-dosa', 'Masala Dosa', ['masala dosa'], [233.3, 33.3, 9.3, 4.7, 350, 1], { piece: 150 }],
  ['veg-biryani', 'Veg Biryani / Pulao', ['veg biryani / pulao', 'veg biryani', 'pulao', 'pulav'], [133.3, 20.0, 4.7, 2.7, 350, 1], { plate: 300 }],
  ['pav-bhaji', 'Pav Bhaji', ['pav bhaji'], [150.0, 20.0, 6.0, 3.3, 400, 3], { plate: 300 }],
  ['jalebi', 'Jalebi', ['jalebi'], [375.0, 75.0, 10.0, 2.5, 50, 50], { piece: 40 }],
  ['ladoo', 'Ladoo', ['ladoo', 'laddu', 'laddoo'], [450.0, 55.0, 22.5, 7.5, 30, 35], { piece: 40 }],
  ['maggi', 'Instant Noodles (Maggi)', ['instant noodles', 'maggi', 'noodles'], [500.0, 68.6, 20.0, 11.4, 900, 2], { piece: 70 }],
  ['sprouts', 'Sprouts', ['sprouts', 'moong sprouts'], [100.0, 16.0, 1.0, 7.0, 20, 2], { katori: 100 }],
  ['soya-chunks', 'Soya Chunks Sabzi', ['soya chunks sabzi', 'soya', 'soya chunks', 'soyabean'], [120.0, 9.3, 4.7, 10.0, 300, 2], { katori: 150 }],
  ['moong-dal-chilla', 'Moong Dal Chilla', ['moong chilla', 'moong dal chilla', 'chilla', 'cheela'], [150.0, 18.8, 3.8, 8.8, 250, 1], { piece: 80 }],
  ['besan-chilla', 'Besan Chilla', ['besan chilla'], [214.3, 22.9, 8.6, 10.0, 280, 1], { piece: 70 }],
  ['peanuts', 'Peanuts', ['peanuts', 'moongfali', 'mungfali'], [566.7, 16.7, 46.7, 23.3, 5, 4], { handful: 30 }],
  ['roasted-chana', 'Roasted Chana', ['roasted chana', 'bhuna chana'], [400.0, 60.0, 6.7, 23.3, 20, 5], { handful: 30 }],
  ['salad', 'Salad', ['salad'], [33.3, 6.7, 0.2, 1.3, 15, 3], { plate: 150 }],
  ['cold-drink', 'Cold Drink', ['cold drink', 'coke', 'pepsi', 'soft drink'], [40.0, 10.4, 0.0, 0.0, 10, 10.6], { glass: 250 }],
  ['pizza', 'Pizza', ['pizza'], [280.0, 33.0, 11.0, 12.0, 600, 4], { piece: 100 }],
  ['burger', 'Burger', ['burger'], [233.3, 26.7, 10.0, 8.0, 500, 5], { piece: 150 }],
  // More everyday Indian foods (added with the coach upgrade).
  ['uttapam', 'Uttapam', ['uttapam', 'uthappam', 'onion uttapam'], [190, 30, 5, 5, 330, 2], { piece: 120 }],
  ['medu-vada', 'Medu Vada', ['medu vada', 'vada', 'wada', 'sambar vada'], [290, 30, 15, 9, 380, 1], { piece: 50 }],
  ['dhokla', 'Dhokla', ['dhokla', 'khaman', 'khaman dhokla'], [160, 25, 4, 6, 450, 4], { piece: 30, plate: 120 }],
  ['sabudana-khichdi', 'Sabudana Khichdi', ['sabudana khichdi', 'sabudana', 'sago khichdi'], [210, 32, 8, 3, 300, 1], { katori: 150, plate: 250 }],
  ['bhatura', 'Bhatura', ['bhatura', 'bhature', 'chole bhature'], [330, 42, 15, 7, 380, 2], { piece: 90 }],
  ['aloo-tikki', 'Aloo Tikki', ['aloo tikki', 'alu tikki', 'tikki'], [210, 28, 9, 3, 400, 1], { piece: 60 }],
  ['kachori', 'Kachori', ['kachori', 'kachauri'], [440, 45, 26, 8, 500, 2], { piece: 60 }],
  ['dal-makhani', 'Dal Makhani', ['dal makhani', 'daal makhani', 'maa ki dal'], [140, 13, 7, 6, 300, 1.5], { katori: 180 }],
  ['kadhi', 'Kadhi', ['kadhi', 'kadhi pakora', 'kadi'], [90, 8, 5, 3, 350, 3], { katori: 180 }],
  ['paneer-butter-masala', 'Paneer Butter Masala', ['paneer butter masala', 'butter paneer', 'shahi paneer', 'paneer makhani'], [230, 9, 18, 9, 450, 5], { katori: 180 }],
  ['tofu', 'Tofu', ['tofu'], [80, 2, 4.5, 8, 10, 0.5], { katori: 100 }],
  ['egg-bhurji', 'Egg Bhurji', ['egg bhurji', 'anda bhurji', 'scrambled egg', 'scrambled eggs'], [180, 3, 13, 12, 350, 1.5], { plate: 120 }],
  ['egg-curry', 'Egg Curry', ['egg curry', 'anda curry'], [150, 5, 10, 9, 400, 2], { katori: 180 }],
  ['chicken-tikka', 'Chicken Tikka', ['chicken tikka'], [150, 3, 6, 22, 500, 1], { plate: 200, piece: 30 }],
  ['tandoori-chicken', 'Tandoori Chicken', ['tandoori chicken', 'chicken tandoori'], [160, 3, 7, 22, 550, 1], { piece: 120, plate: 250 }],
  ['jeera-rice', 'Jeera Rice', ['jeera rice', 'zeera rice'], [160, 27, 4.5, 3, 250, 0.2], { katori: 150, plate: 250 }],
  ['curd-rice', 'Curd Rice', ['curd rice', 'dahi chawal', 'thayir sadam'], [130, 20, 4, 4, 250, 2], { katori: 180, plate: 250 }],
  ['raita', 'Raita', ['raita', 'boondi raita'], [70, 5, 3.5, 3, 200, 4], { katori: 120 }],
  ['chana-salad', 'Boiled Chana', ['boiled chana', 'chana chaat', 'chana salad', 'kala chana'], [140, 23, 2.5, 8, 200, 4], { katori: 150 }],
  ['makhana', 'Makhana', ['makhana', 'fox nuts', 'phool makhana'], [350, 77, 0.5, 9.7, 10, 1], { katori: 25, handful: 15 }],
  ['cashews', 'Cashews', ['cashew', 'cashews', 'kaju'], [553, 30, 44, 18, 12, 6], { handful: 25 }],
  ['walnuts', 'Walnuts', ['walnut', 'walnuts', 'akhrot'], [654, 14, 65, 15, 2, 2.6], { handful: 25 }],
  ['dates', 'Dates', ['dates', 'khajur', 'khajoor'], [282, 75, 0.4, 2.5, 2, 63], { piece: 8 }],
  ['orange', 'Orange', ['orange', 'santra', 'santara', 'mosambi'], [47, 12, 0.1, 0.9, 0, 9], { piece: 130 }],
  ['papaya', 'Papaya', ['papaya', 'papita'], [43, 11, 0.3, 0.5, 8, 8], { katori: 150, plate: 250 }],
  ['guava', 'Guava', ['guava', 'amrood', 'amrud'], [68, 14, 1, 2.6, 2, 9], { piece: 150 }],
  ['watermelon', 'Watermelon', ['watermelon', 'tarbooz', 'tarbuj'], [30, 8, 0.2, 0.6, 1, 6], { katori: 150, plate: 300 }],
  ['grapes', 'Grapes', ['grapes', 'angoor', 'angur'], [69, 18, 0.2, 0.7, 2, 15], { katori: 100 }],
  ['black-coffee', 'Black Coffee', ['black coffee', 'americano', 'espresso'], [2, 0, 0, 0.3, 2, 0], { cup: 200 }],
  ['green-tea', 'Green Tea', ['green tea'], [1, 0, 0, 0, 1, 0], { cup: 200 }],
  ['nimbu-pani', 'Nimbu Pani', ['nimbu pani', 'lemonade', 'shikanji', 'lemon water'], [35, 9, 0, 0, 100, 8], { glass: 250 }],
  ['mango-shake', 'Mango Shake', ['mango shake', 'mango milkshake', 'banana shake', 'milkshake'], [110, 18, 3, 3, 40, 16], { glass: 250 }],
  ['protein-bar', 'Protein Bar', ['protein bar'], [380, 40, 12, 20, 200, 15], { piece: 60 }],
  ['sandwich', 'Veg Sandwich', ['sandwich', 'veg sandwich', 'grilled sandwich'], [220, 30, 8, 7, 450, 4], { piece: 150 }],
  ['paneer-sandwich', 'Paneer Sandwich', ['paneer sandwich'], [250, 26, 11, 11, 450, 3], { piece: 160 }],
  ['momos', 'Veg Momos', ['momos', 'momo', 'dumplings'], [180, 27, 5, 6, 450, 2], { piece: 30, plate: 180 }],
  ['french-fries', 'French Fries', ['french fries', 'fries', 'chips'], [312, 41, 15, 3.4, 210, 0.3], { plate: 120 }],
  ['biscuit', 'Biscuit', ['biscuit', 'biscuits', 'cookie', 'cookies', 'rusk'], [450, 70, 16, 7, 400, 25], { piece: 10 }],
  ['namkeen', 'Namkeen / Bhujia', ['namkeen', 'bhujia', 'mixture', 'chivda'], [530, 40, 36, 15, 900, 3], { handful: 30, katori: 50 }],
  ['cornflakes', 'Cornflakes (dry)', ['cornflakes', 'corn flakes'], [357, 84, 0.4, 7, 700, 8], { katori: 30 }],
  ['muesli', 'Muesli (dry)', ['muesli', 'granola'], [370, 66, 6, 10, 200, 20], { katori: 50 }],
  ['halwa', 'Halwa', ['halwa', 'suji halwa', 'sheera', 'gajar halwa'], [350, 45, 17, 4, 50, 25], { katori: 120 }],
  ['kheer', 'Kheer', ['kheer', 'payasam', 'rice kheer'], [130, 18, 4.5, 4, 60, 13], { katori: 150 }],
  ['rasgulla', 'Rasgulla', ['rasgulla', 'rosogolla', 'rasagola'], [186, 40, 1.5, 4, 30, 37], { piece: 50 }],
  ['chikki', 'Peanut Chikki', ['chikki', 'peanut chikki', 'gajak'], [500, 55, 25, 13, 40, 40], { piece: 25 }],
];

const UNIT_G = { g: 1, ml: 1, l: 1000 };

// Devanagari names, as Chrome's Hindi speech recognition writes them (Hindi and English words alike).
const HI = {
  'uttapam': ['उत्तपम', 'उत्तपा'],
  'medu-vada': ['मेदु वड़ा', 'वड़ा', 'वडा'],
  'dhokla': ['ढोकला', 'खमण'],
  'sabudana-khichdi': ['साबूदाना खिचड़ी', 'साबूदाना'],
  'bhatura': ['भटूरा', 'भटूरे', 'छोले भटूरे'],
  'aloo-tikki': ['आलू टिक्की', 'टिक्की'],
  'kachori': ['कचौरी'],
  'dal-makhani': ['दाल मखनी'],
  'kadhi': ['कढ़ी', 'कढ़ी पकौड़ा'],
  'paneer-butter-masala': ['पनीर बटर मसाला', 'शाही पनीर'],
  'tofu': ['टोफू'],
  'egg-bhurji': ['अंडा भुर्जी', 'एग भुर्जी'],
  'egg-curry': ['अंडा करी', 'एग करी'],
  'chicken-tikka': ['चिकन टिक्का'],
  'tandoori-chicken': ['तंदूरी चिकन'],
  'jeera-rice': ['जीरा राइस', 'जीरा चावल'],
  'curd-rice': ['दही चावल', 'कर्ड राइस'],
  'raita': ['रायता'],
  'chana-salad': ['उबले चने', 'काला चना', 'चना चाट'],
  'makhana': ['मखाना'],
  'cashews': ['काजू'],
  'walnuts': ['अखरोट'],
  'dates': ['खजूर'],
  'orange': ['संतरा', 'मौसमी'],
  'papaya': ['पपीता'],
  'guava': ['अमरूद'],
  'watermelon': ['तरबूज'],
  'grapes': ['अंगूर'],
  'black-coffee': ['ब्लैक कॉफी'],
  'green-tea': ['ग्रीन टी'],
  'nimbu-pani': ['नींबू पानी', 'शिकंजी'],
  'mango-shake': ['मैंगो शेक', 'मिल्कशेक'],
  'protein-bar': ['प्रोटीन बार'],
  'sandwich': ['सैंडविच'],
  'paneer-sandwich': ['पनीर सैंडविच'],
  'momos': ['मोमोज', 'मोमो'],
  'french-fries': ['फ्रेंच फ्राइज़', 'फ्राइज़'],
  'biscuit': ['बिस्कुट', 'रस्क'],
  'namkeen': ['नमकीन', 'भुजिया'],
  'cornflakes': ['कॉर्नफ्लेक्स'],
  'muesli': ['म्यूसली'],
  'halwa': ['हलवा', 'सूजी हलवा', 'गाजर का हलवा'],
  'kheer': ['खीर'],
  'rasgulla': ['रसगुल्ला'],
  'chikki': ['चिक्की', 'गजक'],
  roti: ['रोटी', 'रोटियां', 'चपाती', 'फुल्का'],
  paratha: ['पराठा', 'परांठा', 'पराठे', 'परांठे', 'प्लेन पराठा'],
  'aloo-paratha': ['आलू पराठा', 'आलू परांठा', 'आलू पराठे', 'आलू परांठे', 'आलू के पराठे', 'अलू पराठा'],
  'paneer-paratha': ['पनीर पराठा', 'पनीर परांठा'],
  thepla: ['थेपला'],
  rice: ['राइस', 'चावल', 'भात'],
  dal: ['दाल', 'दाल तड़का', 'तूर दाल', 'मूंग दाल'],
  rajma: ['राजमा'],
  chole: ['छोले', 'छोला', 'चना मसाला'],
  khichdi: ['खिचड़ी'],
  paneer: ['पनीर'],
  'paneer-bhurji': ['पनीर भुर्जी'],
  'palak-paneer': ['पालक पनीर'],
  'paneer-tikka': ['पनीर टिक्का'],
  'aloo-sabzi': ['आलू सब्जी', 'आलू की सब्जी', 'आलू गोभी'],
  bhindi: ['भिंडी', 'भिंडी सब्जी'],
  sabzi: ['सब्जी', 'सब्ज़ी', 'मिक्स वेज'],
  'chicken-curry': ['चिकन करी', 'चिकन मसाला'],
  'chicken-breast': ['चिकन ब्रेस्ट', 'ग्रिल्ड चिकन'],
  biryani: ['बिरयानी', 'चिकन बिरयानी'],
  'fish-curry': ['फिश करी', 'मछली'],
  egg: ['egg-bhurji', 'egg-curry', 'एग', 'अंडा', 'अंडे', 'उबला अंडा', 'उबले अंडे'],
  omelette: ['ऑमलेट', 'आमलेट'],
  dosa: ['डोसा', 'डोसे'],
  idli: ['इडली'],
  sambar: ['सांभर', 'सांबर'],
  poha: ['पोहा'],
  upma: ['उपमा'],
  oats: ['ओट्स'],
  bread: ['ब्रेड', 'टोस्ट'],
  milk: ['दूध', 'मिल्क', 'टोंड मिल्क'],
  curd: ['दही', 'कर्ड', 'योगर्ट'],
  chaas: ['छाछ', 'मट्ठा', 'बटरमिल्क'],
  lassi: ['लस्सी'],
  chai: ['चाय', 'टी'],
  'coconut-water': ['नारियल पानी', 'कोकोनट वाटर'],
  banana: ['केला', 'केले', 'बनाना'],
  apple: ['सेब', 'एप्पल'],
  mango: ['आम', 'मैंगो'],
  almonds: ['बादाम', 'आमंड्स'],
  'peanut-butter': ['पीनट बटर'],
  whey: ['व्हे प्रोटीन', 'वे प्रोटीन', 'प्रोटीन पाउडर', 'प्रोटीन शेक'],
  samosa: ['समोसा', 'समोसे'],
  pakora: ['पकोड़ा', 'पकोड़े', 'भजिया'],
  'vada-pav': ['वड़ा पाव', 'वडापाव'],
  'gulab-jamun': ['गुलाब जामुन'],
  butter: ['बटर', 'मक्खन'],
  ghee: ['घी'],
  sugar: ['चीनी', 'शुगर'],
  ketchup: ['केचप', 'सॉस', 'टोमैटो केचप'],
  'puri': ['पूरी', 'पुरी'],
  'coffee': ['कॉफी', 'कॉफ़ी'],
  'masala-dosa': ['मसाला डोसा'],
  'veg-biryani': ['पुलाव'],
  'pav-bhaji': ['पाव भाजी'],
  'jalebi': ['जलेबी'],
  'ladoo': ['लड्डू'],
  'maggi': ['मैगी'],
  'sprouts': ['अंकुरित'],
  'soya-chunks': ['सोया'],
  'moong-dal-chilla': ['चीला', 'चिल्ला'],
  'besan-chilla': ['बेसन चीला'],
  'peanuts': ['मूंगफली'],
  'roasted-chana': ['भुना चना'],
  'salad': ['सलाद'],
  'cold-drink': ['कोल्ड ड्रिंक'],
  'pizza': ['पिज़्ज़ा', 'पिज्जा'],
  'burger': ['बर्गर'],
};

// Spellings the coach used to know for the same foods (merged in when the coach's list was folded into this one).
const EXTRA_ALIASES = {
  'moong-dal-chilla': ['moong daal chilla', 'moong dal cheela', 'moong daal cheela', 'moong dal chila', 'moong daal chila', 'moong cheela', 'pesarattu', 'मूंग दाल चीला', 'मूंग दाल चिल्ला', 'मूंग चीला', 'मूंग का चीला', 'मूँग दाल चीला'],
  'besan-chilla': ['besan cheela', 'besan chila', 'besan ka chilla', 'gram flour chilla', 'बेसन चिल्ला'],
  'masala-dosa': ['masala dose'],
  'pav-bhaji': ['paav bhaji'],
  'puri': ['puris', 'पूड़ी'],
  'soya-chunks': ['soya chunk', 'soya sabzi', 'soybean', 'nutrela', 'सोया चंक्स', 'सोयाबीन'],
  'salad': ['green salad', 'kheera', 'cucumber', 'खीरा'],
  'sprouts': ['ankurit moong', 'sprouts salad', 'स्प्राउट्स', 'अंकुरित मूंग'],
  'peanuts': ['moongphali', 'groundnuts'],
  'coffee': ['milk coffee', 'filter coffee', 'cold coffee'],
  'maggi': ['नूडल्स'],
  'pizza': ['pizza slice'],
  'burger': ['veg burger'],
  'ladoo': ['besan ladoo', 'motichoor ladoo'],
  'veg-biryani': ['veg pulao'],
  'roti': ['rotee', 'rotiyan', 'chapathi', 'रोटियाँ', 'फुलका'],
  'paratha': ['parotha'],
  'rice': ['chaawal'],
  'dal': ['dhal'],
  'chole': ['चना'],
  'bhindi': ['lady finger', 'ladyfinger'],
  'aloo-sabzi': ['आलू'],
  'chaas': ['chhaas'],
  'poha': ['pohe'],
  'idli': ['idly'],
  'dosa': ['dosai'],
  'khichdi': ['खिचडी'],
  'egg': ['eggs'],
  'omelette': ['omlet'],
  'chicken-curry': ['चिकन'],
  'fish-curry': ['machhli'],
  'whey': ['व्हे'],
  'samosa': ['samose', 'samosas'],
  'pakora': ['pakode', 'पकौड़ा', 'पकौड़े'],
  'vada-pav': ['wada pav', 'वडा पाव'],
};

const SWEET = new Set(['gulab-jamun', 'jalebi', 'ladoo', 'cold-drink']);

// The name the coach says in a Hindi reply: the first Hindi alias unless a better spoken one is listed.
const HI_NAME = {
  rice: 'चावल', egg: 'अंडा', 'chicken-breast': 'चिकन ब्रेस्ट', whey: 'व्हे प्रोटीन', milk: 'दूध',
  'aloo-sabzi': 'आलू की सब्जी', sabzi: 'सब्जी', chai: 'चाय', 'peanut-butter': 'पीनट बटर', 'fish-curry': 'फिश करी',
};

// What each food contains that people commonly avoid, so advice can respect diets and allergies.
const CONTAINS = {
  dairy: ['dal-makhani', 'kadhi', 'paneer-butter-masala', 'curd-rice', 'raita', 'mango-shake', 'paneer-sandwich', 'halwa', 'kheer', 'rasgulla', 'milk', 'curd', 'chaas', 'lassi', 'chai', 'paneer', 'paneer-bhurji', 'palak-paneer', 'paneer-tikka', 'paneer-paratha', 'whey', 'butter', 'ghee', 'gulab-jamun'],
  egg: ['egg', 'omelette'],
  chicken: ['chicken-tikka', 'tandoori-chicken', 'chicken-curry', 'chicken-breast', 'biryani'],
  fish: ['fish-curry'],
};
const containsOf = (id) => Object.keys(CONTAINS).filter((k) => CONTAINS[k].includes(id));

export const FOODS = ROWS.map(([id, name, aliases, n, servings]) => ({
  id,
  name,
  nameHi: HI_NAME[id] ?? HI[id]?.[0] ?? name,
  contains: containsOf(id),
  aliases: [...new Set([...aliases, ...(HI[id] ?? []), ...(EXTRA_ALIASES[id] ?? [])])],
  sweet: SWEET.has(id),
  servings,
  per100: { kcal: n[0], carbs: n[1], fat: n[2], protein: n[3], sodium: n[4], sugar: n[5] },
  verified: false,
  custom: false,
}));

export const FOOD_BY_ID = Object.fromEntries(FOODS.map((f) => [f.id, f]));

export function defaultUnit(food) {
  return Object.keys(food.servings)[0];
}

/** Grams for `qty` of `unit`, or null if this food has no such unit. */
export function toGrams(food, qty, unit) {
  const per = UNIT_G[unit] ?? food.servings[unit];
  return per == null ? null : qty * per;
}

export function nutrientsFor(food, grams) {
  const k = grams / 100;
  const out = {};
  for (const [key, v] of Object.entries(food.per100)) out[key] = Math.round(v * k * 10) / 10;
  out.kcal = Math.round(out.kcal);
  return out;
}

// ---- Custom foods: added by the user (by hand, or after the AI estimated the macros). Kept in the store file
// and loaded into this same table at startup, so the parser, the AI prompt and the diary all see them.
export const CUSTOM_UNITS = ['piece', 'katori', 'glass', 'cup', 'plate', 'tbsp', 'tsp', 'scoop', 'handful', 'bottle'];
export const MAX_CUSTOM = 300;

/** Bumps on every custom-food change, so caches built from the table (aliases, the AI prompt) know to rebuild. */
export let foodsVersion = 0;

const num = (v, lo, hi, what) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be between ${lo} and ${hi}`);
  return n;
};

/** Validate a custom food and turn "values per serving" into the table's per-100 g shape. Throws on bad input. */
export function buildCustomFood(def) {
  const name = String(def?.name ?? '').trim().slice(0, 60);
  if (name.length < 2) throw new Error('give the food a name');
  const unit = CUSTOM_UNITS.includes(def.unit) ? def.unit : 'piece';
  const grams = num(def.grams, 1, 2000, 'serving size in grams');
  const k = 100 / grams;
  const kcal = num(def.kcal, 0, 3000, 'calories');
  const protein = num(def.protein ?? 0, 0, 300, 'protein');
  const carbs = num(def.carbs ?? 0, 0, 500, 'carbs');
  const fat = num(def.fat ?? 0, 0, 300, 'fat');
  // Atwater check: 4/4/9 kcal per gram of protein/carbs/fat. A wild mismatch is almost certainly a typo.
  const implied = protein * 4 + carbs * 4 + fat * 9;
  if (kcal > 20 && Math.abs(implied - kcal) > Math.max(60, kcal * 0.5)) {
    throw new Error(`calories (${kcal}) do not match the macros (about ${Math.round(implied)} kcal); check the numbers`);
  }
  const id = `custom-${name.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, '-').replace(/^-|-$/g, '') || 'food'}`;
  const aliases = [...new Set([name.toLowerCase(), ...(Array.isArray(def.aliases) ? def.aliases : String(def.aliases ?? '').split(','))
    .map((a) => String(a).toLowerCase().trim()).filter((a) => a.length >= 2 && a.length <= 40)])].slice(0, 10);
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    id, name, nameHi: String(def.nameHi || name), contains: [], aliases, servings: { [unit]: grams },
    per100: { kcal: r1(kcal * k), carbs: r1(carbs * k), fat: r1(fat * k), protein: r1(protein * k), sodium: 0, sugar: 0 },
    verified: false, custom: true,
  };
}

export function addCustomFood(def) {
  const food = buildCustomFood(def);
  if (FOOD_BY_ID[food.id] && !FOOD_BY_ID[food.id].custom) throw new Error(`"${food.name}" is already in the built-in list`);
  const old = FOODS.findIndex((f) => f.id === food.id);
  if (old >= 0) FOODS[old] = food; // same name again: update it
  else {
    if (FOODS.filter((f) => f.custom).length >= MAX_CUSTOM) throw new Error('too many custom foods');
    FOODS.push(food);
  }
  FOOD_BY_ID[food.id] = food;
  foodsVersion++;
  return food;
}

export function removeCustomFood(id) {
  const i = FOODS.findIndex((f) => f.id === id && f.custom);
  if (i < 0) return false;
  FOODS.splice(i, 1);
  delete FOOD_BY_ID[id];
  foodsVersion++;
  return true;
}

/** The custom foods, in the shape the store keeps (they are rebuilt through addCustomFood at startup). */
export const customFoodDefs = () => FOODS.filter((f) => f.custom).map((f) => ({ ...f }));

/** Startup: put the saved custom foods back into the table. */
export function loadCustomFoods(list) {
  for (const f of Array.isArray(list) ? list : []) {
    if (f?.id && f.per100 && f.servings && !FOOD_BY_ID[f.id]) {
      const food = { ...f, custom: true };
      FOODS.push(food);
      FOOD_BY_ID[food.id] = food;
    }
  }
  foodsVersion++;
}
