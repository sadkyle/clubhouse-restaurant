// 2026 banquet packages, as seed rows for fsheets.packages (migration 010 is generated from this file).
// course: { name, pick (number, or null when everything is included), extra (extra picks allowed at the package's extra price),
//           guest (guests choose between the picked items at the event, so supplements make a range), items }
// item: { name, desc, tags, supp (per person supplement), price (per person, for items priced on their own) }

const I = (name, desc = '', tags = '', more = {}) => ({ name, desc, tags, ...more })

const FIRST_LUNCH = [
  I('Mixed Greens Salad', 'carrots, cucumbers, onions, tomatoes, balsamic vinaigrette', 'GF/VG'),
  I('Caesar Salad', 'romaine, parmesan, croutons, caesar dressing', 'GF/VG'),
  I('Creamy Tomato & White Bean Soup', 'basil pesto', 'GF/VG'),
  I('Cream of Mushroom Soup', 'crispy quinoa', 'GF/VG'),
]
const FIRST_DINNER = [
  I('Mixed Greens Salad', 'carrots, cucumbers, onions, tomatoes, balsamic vinaigrette', 'GF/VG'),
  I('Caesar Salad', 'romaine, parmesan, croutons, caesar dressing', 'GF'),
  I('Italian Salad', 'chopped romaine, radicchio, cucumber, red onion, cherry tomato, pepperoncini, shaved parmesan, red wine vinaigrette', 'GF/VG'),
  I('Creamy Tomato & White Bean Soup', 'basil pesto', 'GF/VG'),
  I('Cream of Mushroom Soup', 'crispy quinoa', 'GF/VG'),
  I('Crab Bisque', 'old bay crouton'),
]
const SIDES_LUNCH = [
  I('Mashed Potatoes', 'butter, cream', 'GF/VG'),
  I('Baby Yukon Lyonnaise Potato', 'caramelized onion', 'GF/VG/V'),
  I('Assorted Seasonal Vegetables', 'shallots', 'GF/VG/V'),
  I('Green Beans Almondine', 'toasted almond', 'GF/VG'),
  I('Wild Rice Pilaf', 'dried cranberries', 'VG/V'),
]
const SIDES_DINNER = [
  ...SIDES_LUNCH,
  I('Roasted Asparagus', 'olive oil, salt, pepper', 'GF/VG/V'),
  I('Macaroni and Cheese Gratin', 'butter, cream, cheese', 'VG'),
]
const DESSERT = [
  I('Opus Torte', 'hazelnut, grand marnier anglaise', 'GF/VG'),
  I('New York Cheesecake', 'marinated strawberries', 'VG'),
  I('Cookie Platter', 'assorted cookies, per table', 'VG'),
]

export const PACKAGES = [
  {
    name: "Butlered Hors d'Oeuvres", kind: 'food', price: 30, includes: 'One-hour reception',
    courses: [{ name: "Butlered Hors d'Oeuvres", pick: 4, items: [
      I('Ahi Tuna Tostada', 'cilantro lime crema', 'GF'),
      I('Filet Mignon Crostini', 'horseradish cream'),
      I('Coconut Chicken', 'mango sauce'),
      I('Classic Tomato Bruschetta Crostini', '', 'VG'),
      I('Mediterranean Stuffed Mushrooms', '', 'GF/V/VG'),
      I('Mac & Cheese Fritters', 'sundried tomato pesto', 'VG'),
      I('Lemongrass and Chicken Potstickers', 'sweet chili sauce'),
      I('Wild Mushroom Arancini', 'tomato chutney', 'VG/V'),
      I('Mini Crab Cakes', 'remoulade'),
      I('Cocktail Franks', 'dijon mustard'),
      I('Shrimp Cocktail', 'cocktail sauce'),
    ] }],
  },
  {
    name: "Stationary Hors d'Oeuvres", kind: 'food', price: null, includes: 'One-hour reception, priced per item',
    courses: [{ name: 'Stations', pick: null, optional: true, items: [
      I('Hummus', 'tomato, cucumber, olives, feta, naan bread', 'VG', { price: 8 }),
      I('Cheese & Charcuterie', 'artisan cheeses, cured & smoked meats, olives, grapes, nuts, honeycomb', 'GF/VG', { price: 17 }),
      I('Shrimp Cocktail', 'cocktail sauce', '', { price: 12 }),
      I('Cheese & Vegetable', 'domestic cheeses, assorted seasonal vegetable, fruit', 'GF/VG', { price: 11 }),
      I('Garden Vegetables', 'assorted seasonal vegetable, ranch dressing', 'GF/VG', { price: 6 }),
      I('Stromboli Station', 'Italian and Vegetable', '', { price: 17 }),
      I('Flatbread Station', 'Mediterranean and Pepperoni', '', { price: 16 }),
    ] }],
  },
  {
    name: 'Plated Lunch', kind: 'food', price: 45, extra_price: 6,
    includes: 'Bread & butter, iced tea, lemonade, coffee and hot tea',
    courses: [
      { name: 'First Course', pick: 1, extra: true, items: FIRST_LUNCH },
      { name: 'Main Course', pick: 2, extra: true, guest: true, items: [
        I('Chicken Marsala', 'caramelized wild mushrooms', 'GF'),
        I('Classic Crab Cake', '6 oz. jumbo lump, remoulade sauce'),
        I('Smash Burger', 'two 4 oz. angus beef patties, american cheese, lettuce, tomato, onion, french fries'),
        I('Quiche Florentine', 'eggs, spinach, tomato, gruyere cheese', 'VG'),
        I('Sesame Hoisin Glazed Salmon', 'pineapple relish', 'GF'),
        I('6 oz Filet Mignon', 'red wine demi', 'GF'),
      ] },
      { name: 'Seasonal Sides', pick: 2, items: SIDES_LUNCH },
      { name: 'Dessert', pick: 1, items: DESSERT },
    ],
  },
  {
    name: 'Plated Dinner', kind: 'food', price: 55, extra_price: 6,
    includes: 'Bread, butter, iced tea, lemonade, coffee and hot tea',
    courses: [
      { name: 'First Course', pick: 1, extra: true, items: FIRST_DINNER },
      { name: 'Main Course', pick: 2, extra: true, guest: true, items: [
        I('Chicken Marsala', 'caramelized wild mushrooms', 'GF'),
        I('Classic Crab Cakes', 'two 4 oz. jumbo lump, remoulade sauce'),
        I('Rack of Lamb', 'whole grain mustard demi', 'GF'),
        I('Sesame Hoisin Glazed Salmon', 'pineapple relish', 'GF'),
        I('Herb Roasted Salmon', 'cucumber dill crème fraiche', 'GF'),
        I('Double Cut Pork Chop', 'apple cider jus', 'GF'),
        I('Stuffed Branzino', 'crab imperial'),
        I('8 oz. Filet Mignon', 'red wine demi', 'GF', { supp: 15 }),
        I('8 oz. Filet Mignon & Crab Cake', 'red wine demi, remoulade sauce', '', { supp: 25 }),
      ] },
      { name: 'Seasonal Sides', pick: 2, items: SIDES_DINNER },
      { name: 'Dessert', pick: 1, items: DESSERT },
    ],
  },
  {
    name: 'Breakfast Buffet', kind: 'food', price: 30, min_guests: 20,
    includes: 'Coffee, hot tea and orange juice',
    courses: [
      { name: 'Breakfast Buffet', pick: null, items: [
        I('Eggs', 'scrambled', 'GF'), I('Pancakes', 'butter, maple syrup'), I('Bacon', 'applewood smoked', 'GF'),
        I('Sausage', 'pork', 'GF'), I('Home Fries', 'onions, peppers'), I('Fresh Fruit Salad', 'assorted seasonal', 'GF'),
        I('English Muffins', 'butter, jelly'), I('Pastries', 'assorted breakfast'),
      ] },
      { name: 'Stations', pick: null, optional: true, items: [
        I('Omelet Station', 'american, cheddar, provolone, cubed ham, broccoli, spinach, peppers, onions, mushrooms', '', { supp: 5 }),
        I('Waffle Station', 'homemade waffles, berries, whipped cream, chocolate sauce, chocolate chips, candied nuts', '', { supp: 5 }),
      ] },
    ],
  },
  {
    name: 'Lunch Buffet', kind: 'food', price: 45, extra_price: 6,
    includes: 'Bread, butter, cookie platter, iced tea, lemonade, coffee and hot tea',
    courses: [
      { name: 'Appetizer', pick: 1, extra: true, items: FIRST_LUNCH },
      { name: 'Entrées', pick: 2, extra: true, items: [
        I('Chicken Marsala', 'caramelized wild mushrooms', 'GF'),
        I('Classic Crab Cakes', 'remoulade sauce, tartar sauce'),
        I('Tri-Colored Tortellini', 'sweet peas, sundried tomato, roasted garlic alfredo'),
        I('Sesame Hoisin Glazed Salmon', 'pineapple relish', 'GF'),
        I('Chicken Milanese', 'panko breaded, lemon caper sauce'),
        I('Beef Bourguignon', 'pearl onion, mushrooms, red wine demi glaze', 'GF'),
      ] },
      { name: 'Seasonal Sides', pick: 2, items: SIDES_LUNCH },
    ],
  },
  {
    name: 'Dinner Buffet', kind: 'food', price: 55, extra_price: 6,
    includes: 'Bread, butter, cookie & brownie platter, iced tea, lemonade, coffee and hot tea',
    courses: [
      { name: 'Appetizer', pick: 1, extra: true, items: FIRST_DINNER },
      { name: 'Entrées', pick: 2, extra: true, items: [
        I('Chicken Marsala', 'caramelized wild mushrooms', 'GF'),
        I('Classic Crab Cakes', 'jumbo lump, remoulade and tartar sauce'),
        I('Sesame Hoisin Glazed Salmon', 'pineapple relish', 'GF'),
        I('Tri-Colored Tortellini', 'sweet peas, sundried tomato, roasted garlic alfredo'),
        I('Herb Roasted Salmon', 'cucumber dill crème fraiche', 'GF'),
        I('Grilled Pork Tenderloin', 'apple cider jus', 'GF'),
        I('Beef Bourguignon', 'pearl onion, mushroom, red wine demi glaze', 'GF'),
        I('Grilled Beef Tenderloin', 'carving station, green peppercorn sauce', 'GF', { supp: 18 }),
        I('Prime Rib of Beef', 'carving station, horseradish cream, au jus', 'GF', { supp: 18 }),
      ] },
      { name: 'Seasonal Sides', pick: 2, items: SIDES_DINNER },
    ],
  },
  {
    name: 'Memorial Luncheon Buffet', kind: 'food', price: 45, extra_price: 6,
    includes: 'Cheese & vegetable platter, cookie platter, iced tea, lemonade, coffee station',
    courses: [
      { name: 'Starter', pick: 1, items: [
        I('Mixed Greens Salad', 'carrots, onions, cucumbers, tomatoes, balsamic vinaigrette', 'GF/VG'),
        I('Caesar Salad', 'romaine, parmesan, croutons, caesar dressing', 'GF'),
        I('Creamy Tomato & White Bean Soup', 'basil pesto', 'GF/VG'),
        I('Cream of Mushroom Soup', 'crispy quinoa', 'GF/VG'),
      ] },
      { name: 'Entrées', pick: 2, extra: true, items: [
        I('Chicken Marsala', 'caramelized wild mushrooms', 'GF'),
        I('Sesame Hoisin Glazed Salmon', 'pineapple relish', 'GF'),
        I('Tri-Colored Tortellini', 'sweet peas, sundried tomato, roasted garlic alfredo', 'VG'),
        I('Beef Bourguignon', 'mushroom, onion, red wine demi'),
      ] },
      { name: 'Seasonal Sides', pick: 2, items: [
        I('Mashed Potatoes', 'butter, cream', 'GF/VG'),
        I('Baby Yukon Lyonnaise Potatoes', 'caramelized onion', 'GF/VG/V'),
        I('Green Beans Almondine', 'toasted almonds', 'GF/VG'),
        I('Assorted Seasonal Vegetables', 'shallots', 'GF/VG'),
        I('Wild Rice Pilaf', 'dried cranberries', 'GF/VG'),
      ] },
    ],
  },
  {
    name: 'Small Outing BBQ Buffet', kind: 'food', price: 35, min_guests: 16,
    includes: 'Iced tea, lemonade, coffee and hot tea. 40pp under 16 guests',
    courses: [{ name: 'BBQ Buffet', pick: null, items: [
      I('From the Grill', 'cheeseburgers, grilled chicken, sausage, hot dogs'),
      I('Deli Selections', 'tuna salad, chicken salad'),
      I('Fresh Salads and Sides', 'fresh fruit salad, cole slaw, potato salad'),
      I('Cookie and Brownie Platter'),
    ] }],
  },
  {
    name: 'Deli Lunch Buffet', kind: 'food', price: 30,
    includes: 'Meeting package addendum',
    courses: [{ name: 'Deli Lunch Buffet', pick: null, items: [
      I('Mixed Greens Salad'), I('Assorted Sandwich and Wrap Platters'), I('Potato Chips'), I('Pasta Salad'), I('Cookie & Brownie Platter'),
    ] }],
  },
  {
    name: 'Meeting Package', kind: 'food', price: null,
    includes: 'Half day $200, full day $300 as a charge',
    courses: [
      { name: 'Continental Breakfast', pick: null, optional: true, items: [
        I('Continental Breakfast', 'assorted breakfast pastries, fresh fruit salad, fresh bagels, butter, cream cheese, individual yogurts, breakfast bars, coffee, tea, orange juice'),
      ] },
      { name: 'Beverage Station', pick: null, items: [I('Beverage Station', 'assorted sodas, bottled water, coffee, hot tea')] },
      { name: 'Afternoon Snacks', pick: 2, items: [
        I('Granola Bars'), I('Fresh Fruit Salad'), I('Potato Chips & Hard Pretzels'), I('Cookie & Brownie Platter'), I('Vegetable Platter'),
      ] },
    ],
  },
  { name: 'Consumption Bar', kind: 'bev', price: null, includes: 'All drinks charged upon consumption', courses: [] },
  { name: 'Wine and Beer', kind: 'bev', price: 15, addl: 11, includes: 'House wine, draft and bottled beer', courses: [] },
  { name: 'Signature Open Bar', kind: 'bev', price: 18, addl: 13, includes: 'All wine by the glass, beer, and signature spirits', courses: [] },
  { name: 'Premium Open Bar', kind: 'bev', price: 23, addl: 15, includes: 'All wines by the glass, beer, and premium spirits', courses: [] },
]

// Charges T adds often. They show up as quick picks when adding a charge.
export const PRESETS = [
  { label: 'Room Fee', amount: 350, house: false, tax: 0 },
  { label: 'Valet', amount: 100, house: false, tax: 0 },
  { label: 'Meeting Room, Half Day', amount: 200, house: false, tax: 0 },
  { label: 'Meeting Room, Full Day', amount: 300, house: false, tax: 0 },
  { label: 'Meeting Room Fee, Non-member', amount: 50, house: false, tax: 0 },
]
