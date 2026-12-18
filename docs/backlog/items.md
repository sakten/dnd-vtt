# Магические предметы XDMG: разбор каталога

Назад: [docs/README.md](../README.md).

Снимок 5e.tools `data/items.json` (XDMG, SRD 5.2). Всего записей XDMG: **612**. Критерий «простой» — все свойства предмета выражаются текущей схемой `ItemDef` и движком без доработок (пассивные модификаторы/набор характеристик/чувства/сопротивления, активные действия-заклинания по зарядам или без них, расходники); «сложный» — нужна новая механика или подсистема (оружие/доспехи, свитки, хранение, призывы, превращения/скорости, реакции, случайные таблицы, выбор и т.п.).

## Итог

- **Стандартная броня XPHB — 13 предметов** (12 доспехов + щит) добавлена в каталог (`items.json`: `standard: true`, паспорт `armor`; слоты `armor`/`shield`, щит — левая рука; AC — `rules/armor.ts`, галка ручного AC `acManual`). Каталог: **126 предметов** (113 XDMG + 13 XPHB).
- **149** — немагические записи (сокровища, безделушки, провизия, взрывчатка): в каталог магических предметов не входят (две гранаты уже добавлены вручную).
- **28** — групповые/табличные записи-указатели (`varies` и списки вариантов), не отдельные предметы: Armor of Resistance (rare), Armor of Vulnerability (rare), Bag of Tricks (uncommon), Belt of Giant Strength (varies), Carpet of Flying (very rare), Dragon Scale Mail (very rare), Elemental Gem (uncommon), Enspelled Armor (varies), Enspelled Staff (varies), Enspelled Weapon (varies), Eye and Hand of Vecna (artifact), Figurine of Wondrous Power (varies), Horn of Valhalla (varies), Instrument of the Bards (varies), Ioun Stone (varies), Manual of Golems (very rare), Potion of Giant Strength (varies), Potion of Resistance (uncommon), Potions of Healing (varies), Quaal's Feather Token (varies), Ring of Elemental Command (legendary), Ring of Resistance (rare), Rod of the Pact Keeper (varies), Scroll of Protection (rare), Scroll of Titan Summoning (legendary), Spell Scroll (varies), Wand of the War Mage (varies), Wraps of Unarmed Power (varies).
- **435** конкретных магических предметов:
  - **простые: 91** — 53 уже в каталоге (25 снаряжения + 28 зелий) + 20 новых из партии 1 + 15 из партии 2 (поддержаны движком: `abilityBonus`, `baseCharges`, `selfOnly`, активные действия-заклинания) + 3 из партии 3 (`endsConditions`, `damage`+`save`, `maximizeHitDice`);
  - **из сложных реализовано: 20** — кольца партии 4 (5) + магические доспехи/щиты партии 5 (15: паспорт `armor` из raw, активный иммунитет, `initiative`-модификаторы);
  - **сложные: 324** — по категориям: Жезлы-скипетры — 11, Чудесные предметы, фокусы, инструменты — 204, Доспехи и щиты — 4, Оружие — 18, Зелья и масла — 14, Посохи — 22, Кольца — 13, Свитки — 31, Жезлы — 7.

## Простые — уже в каталоге (53)

Amulet of Health, Belt of Hill Giant Strength, Boots of Elvenkind, Cloak of Protection, Eyes of the Eagle, Gauntlets of Ogre Power, Goggles of Night, Headband of Intellect, Mantle of Spell Resistance, Periapt of Proof against Poison, Potion of Acid Resistance, Potion of Cloud Giant Strength, Potion of Cold Resistance, Potion of Fire Breath, Potion of Fire Giant Strength, Potion of Fire Resistance, Potion of Flying, Potion of Force Resistance, Potion of Frost Giant Strength, Potion of Greater Healing, Potion of Greater Invisibility, Potion of Healing, Potion of Heroism, Potion of Hill Giant Strength, Potion of Invisibility, Potion of Invulnerability, Potion of Lightning Resistance, Potion of Necrotic Resistance, Potion of Poison Resistance, Potion of Psychic Resistance, Potion of Pugilism, Potion of Radiant Resistance, Potion of Speed, Potion of Stone Giant Strength, Potion of Storm Giant Strength, Potion of Superior Healing, Potion of Supreme Healing, Potion of Thunder Resistance, Ring of Acid Resistance, Ring of Animal Influence, Ring of Cold Resistance, Ring of Fire Resistance
Ring of Invisibility, Ring of Lightning Resistance, Ring of Necrotic Resistance, Ring of Protection, Ring of Psychic Resistance, Ring of Radiant Resistance, Ring of Thunder Resistance, Stone of Good Luck, Wand of Fireballs, Wand of Magic Missiles, Wand of Web

## Простые — партия 1, добавлена (20)

+1 Wand of the War Mage, +2 Wand of the War Mage, +3 Wand of the War Mage, Belt of Cloud Giant Strength, Belt of Fire Giant Strength, Belt of Frost Giant Strength, Belt of Stone Giant Strength, Belt of Storm Giant Strength, Circlet of Blasting, Eyes of Charming, Gloves of Thievery, Hat of Disguise, Helm of Comprehending Languages, Ioun Stone, Protection, Medallion of Thoughts, Ring of Force Resistance, Ring of Poison Resistance, Wand of Lightning Bolts, Wand of Magic Detection, Wand of Polymorph

## Простые — партия 2, добавлена (15)

Wand of Binding, Wand of Fear, Staff of Healing, Staff of Fire, Staff of Frost, Ioun Stone, Agility, Ioun Stone, Fortitude, Ioun Stone, Insight, Ioun Stone, Intellect, Ioun Stone, Leadership, Ioun Stone, Strength, Ring of Jumping, Ring of Water Walking, Boots of Levitation, Ring of Telekinesis

## Простые — партия 3, добавлена (3)

Elixir of Health, Potion of Poison, Potion of Vitality

## Из сложных — кольца партии 4, добавлены (5)

Ring of Warmth (`mechanics.damageReduction` — холод −2d8 без зарядов), Ring of Free Action (`conditionImmunities` + `immuneToSpeedReduction` + `ignoresDifficultTerrain`), Ring of Evasion (`saveSuccessReaction` — реакция на провал DEX-спасброска, 3 заряда), Ring of the Ram (`effect: 'ram'` — атака +7, 2d10 силового за заряд, толчок 5 фт за заряд; ломание предметов — текстом), Ring of Regeneration (`byDesign` — только описание, регенерация вне боя отыгрышем).

## Из сложных — магические доспехи/щиты, партия 5, добавлены (15)

Black/Blue/Brass/Bronze/Copper/Gold/Green/Red/Silver/White Dragon Scale Mail (паспорт `armor` среднего доспеха 14+Лов≤2, +1 AC, помеха Скрытности, сопротивление стихии по цвету; преимущество на спасброски против Frightful Presence/дыхания драконов и поиск дракона — текстом), Sentinel Shield (преимущество на инициативу и Восприятие), Spellguard Shield (преимущество на спасброски от магии, помеха атакам заклинаниями по вам), Glamoured Studded Leather (лёгкий доспех 12+Лов, +1 AC; смена облика — текстом), Armor of Invulnerability (тяжёлый 18, сопротивление B/P/S, действие «Металлическая оболочка» — иммунитет B/P/S на 10 мин, 1 заряд/долгий отдых, снимается со снятием брони), Shield of Expression (косметика — текстом). Бросок инициативы теперь учитывает модификаторы `initiative` из эффектов (заодно Звериный инстинкт, Бдительный, Выдающийся атлет).

## Сложные (324)

Нужны новые механики/подсистемы: оружие и доспехи (нет системы экипировки оружия/брони), свитки (нет расходника-свитка), хранение/призывы/превращения/скорости (плавание, лазание, полёт), реакции, случайные таблицы, выбор типа/существа, владение/языки, лечение вне заклинаний, урон-снижение и т.п.

### Жезлы-скипетры (11)


+1 Rod of the Pact Keeper, +2 Rod of the Pact Keeper, +3 Rod of the Pact Keeper, Immovable Rod, Rod of Absorption, Rod of Alertness, Rod of Lordly Might, Rod of Resurrection, Rod of Rulership, Rod of Security, Tentacle Rod

### Чудесные предметы, фокусы, инструменты (204)

+1 Wraps of Unarmed Power, +2 Wraps of Unarmed Power, +3 Wraps of Unarmed Power, Alchemy Jug, Amulet of Proof against Detection and Location, Amulet of the Planes, Apparatus of Kwalish, Baba Yaga's Dancing Broom, Bag of Beans, Bag of Devouring, Bag of Holding, Bag of Tricks, Gray, Bag of Tricks, Rust, Bag of Tricks, Tan, Bead of Force, Bead of Nourishment, Bead of Refreshment, Belt of Dwarvenkind, Book of Exalted Deeds, Book of Vile Darkness, Boots of False Tracks, Boots of Speed, Boots of Striding and Springing, Boots of the Winterlands, Bowl of Commanding Water Elementals, Bracers of Archery, Bracers of Defense, Brazier of Commanding Fire Elementals, Brooch of Shielding, Broom of Flying, Candle of Invocation, Candle of the Deep, Cap of Water Breathing, Cape of the Mountebank, Carpet of Flying, 3 ft. × 5 ft., Carpet of Flying, 4 ft. × 6 ft., Carpet of Flying, 5 ft. × 7 ft., Carpet of Flying, 6 ft. × 9 ft., Cauldron of Rebirth, Censer of Controlling Air Elementals, Charlatan's Die, Chime of Opening, Cloak of Arachnida, Cloak of Billowing, Cloak of Displacement
Cloak of Elvenkind, Cloak of Invisibility, Cloak of Many Fashions, Cloak of the Bat, Cloak of the Manta Ray, Clockwork Amulet, Clothes of Mending, Crystal Ball, Crystal Ball of Mind Reading, Crystal Ball of Telepathy, Crystal Ball of True Seeing, Cube of Force, Cube of Summoning, Cubic Gate, Daern's Instant Fortress, Dark Shard Amulet, Decanter of Endless Water, Deck of Illusions, Deck of Many Things, Demonomicon of Iggwilv, Dimensional Shackles, Dread Helm, Driftglobe, Dust of Disappearance, Dust of Dryness, Dust of Sneezing and Choking, Ear Horn of Hearing, Efreeti Bottle, Elemental Gem, Blue Sapphire, Elemental Gem, Emerald, Elemental Gem, Red Corundum, Elemental Gem, Yellow Diamond, Enduring Spellbook, Ersatz Eye, Eversmoking Bottle, Eye of Vecna, Eyes of Minute Seeing, Figurine of Wondrous Power, Bronze Griffon, Figurine of Wondrous Power, Ebony Fly, Figurine of Wondrous Power, Golden Lions, Figurine of Wondrous Power, Ivory Goats, Figurine of Wondrous Power, Marble Elephant, Figurine of Wondrous Power, Obsidian Steed, Figurine of Wondrous Power, Onyx Dog
Figurine of Wondrous Power, Serpentine Owl, Figurine of Wondrous Power, Silver Raven, Folding Boat, Gem of Brightness, Gem of Seeing, Gloves of Missile Snaring, Gloves of Swimming and Climbing, Hag Eye, Hand of Vecna, Hat of Many Spells, Hat of Vermin, Hat of Wizardry, Helm of Brilliance, Helm of Telepathy, Helm of Teleportation, Heward's Handy Haversack, Heward's Handy Spice Pouch, Horn of Blasting, Horn of Silent Alarm, Horn of Valhalla, Brass, Horn of Valhalla, Bronze, Horn of Valhalla, Iron, Horn of Valhalla, Silver, Horseshoes of a Zephyr, Horseshoes of Speed, Instrument of Illusions, Instrument of Scribing, Instrument of the Bards, Anstruth Harp, Instrument of the Bards, Canaith Mandolin, Instrument of the Bards, Cli Lyre, Instrument of the Bards, Doss Lute, Instrument of the Bards, Fochlucan Bandore, Instrument of the Bards, Mac-Fuirmidh Cittern, Instrument of the Bards, Ollamh Harp, Ioun Stone, Absorption, Ioun Stone, Awareness, Ioun Stone, Greater Absorption
Ioun Stone, Mastery, Ioun Stone, Regeneration, Ioun Stone, Reserve, Ioun Stone, Sustenance, Iron Bands of Bilarro, Iron Flask, Keoghtom's Ointment, Lantern of Revealing, Lock of Trickery, Manual of Bodily Health, Manual of Clay Golems, Manual of Flesh Golems, Manual of Gainful Exercise, Manual of Iron Golems, Manual of Quickness of Action, Manual of Stone Golems, Mirror of Life Trapping, Mystery Key, Nature's Mantle, Necklace of Adaptation, Necklace of Fireballs, Necklace of Prayer Beads, Nolzur's Marvelous Pigments, Orb of Direction, Orb of Dragonkind, Orb of Time, Pearl of Power, Perfume of Bewitching, Periapt of Health, Periapt of Wound Closure, Pipe of Smoke Monsters, Pipes of Haunting, Pipes of the Sewers, Pole of Angling, Pole of Collapsing, Portable Hole, Pot of Awakening, Prosthetic Limb, Quaal's Feather Token, Anchor, Quaal's Feather Token, Bird, Quaal's Feather Token, Fan, Quaal's Feather Token, Swan Boat, Quaal's Feather Token, Tree, Quaal's Feather Token, Whip, Quiver of Ehlonna, Rival Coin, Robe of Eyes, Robe of Scintillating Colors, Robe of Stars
Robe of the Archmagi, Robe of Useful Items, Rope of Climbing, Rope of Entanglement, Rope of Mending, Ruby of the War Mage, Saddle of the Cavalier, Scarab of Protection, Sending Stones, Slippers of Spider Climbing, Sovereign Glue, Sphere of Annihilation, Spirit Board, Stone of Controlling Earth Elementals, Talisman of Pure Good, Talisman of the Sphere, Talisman of Ultimate Evil, Talking Doll, Tankard of Sobriety, Tome of Clear Thought, Tome of Leadership and Influence, Tome of the Stilled Tongue, Tome of Understanding, Universal Solvent, Veteran's Cane, Well of Many Worlds, Wind Fan, Winged Boots, Wings of Flying

### Доспехи и щиты (4)

Animated Shield, Arrow-Catching Shield, Shield of Missile Attraction, Shield of the Cavalier

### Оружие (18)

Axe of the Dwarvish Lords, Blackrazor, Dagger of Venom, Dwarven Thrower, Javelin of Lightning, Lute of Thunderous Thumping, Mace of Disruption, Mace of Smiting, Mace of Terror, Quarterstaff of the Acrobat, Scimitar of Speed, Sun Blade, Sword of Answering, Sword of Kas, Thunderous Greatclub, Trident of Fish Command, Wave, Whelm

### Зелья и масла (14, отложены)

Oil of Etherealness, Oil of Sharpness, Oil of Slipperiness, Philter of Love, Potion of Animal Friendship, Potion of Clairvoyance, Potion of Climbing, Potion of Comprehension, Potion of Diminution, Potion of Gaseous Form, Potion of Growth, Potion of Longevity, Potion of Mind Reading, Potion of Water Breathing

Причины: нет заклинания/эфирного слоя (Oil of Etherealness), нет баффа оружия (Oil of Sharpness), нужна зона Grease для второго режима (Oil of Slipperiness), отложенный триггер «увиденное существо» (Philter of Love), каст по зверям (Animal Friendship), нет автоматизации заклинаний/размера/газообразной формы/языков/чтения мыслей (Clairvoyance, Comprehension, Diminution, Gaseous Form, Growth, Mind Reading), нет скоростей/дыхания (Climbing, Water Breathing), нет возраста (Longevity).

### Посохи (22)

Enspelled Staff (Cantrip), Enspelled Staff (Level 1), Enspelled Staff (Level 2), Enspelled Staff (Level 3), Enspelled Staff (Level 4), Enspelled Staff (Level 5), Enspelled Staff (Level 6), Enspelled Staff (Level 7), Enspelled Staff (Level 8), Staff of Adornment, Staff of Birdcalls, Staff of Charming, Staff of Flowers, Staff of Power, Staff of Striking, Staff of Swarming Insects, Staff of the Adder, Staff of the Magi, Staff of the Python, Staff of the Woodlands, Staff of Thunder and Lightning, Staff of Withering

### Кольца (13)

Ring of Djinni Summoning, Ring of Elemental Command (Air), Ring of Elemental Command (Earth), Ring of Elemental Command (Fire), Ring of Elemental Command (Water), Ring of Feather Falling, Ring of Mind Shielding, Ring of Shooting Stars, Ring of Spell Storing, Ring of Spell Turning, Ring of Swimming, Ring of Three Wishes, Ring of X-ray Vision

### Свитки (31)

Scroll of Protection (Aberrations), Scroll of Protection (Beasts), Scroll of Protection (Celestials), Scroll of Protection (Constructs), Scroll of Protection (Dragons), Scroll of Protection (Elementals), Scroll of Protection (Fey), Scroll of Protection (Fiends), Scroll of Protection (Giants), Scroll of Protection (Humanoids), Scroll of Protection (Monstrosities), Scroll of Protection (Oozes), Scroll of Protection (Plants), Scroll of Protection (Undead), Scroll of Titan Summoning (Animal Lord), Scroll of Titan Summoning (Blob of Annihilation), Scroll of Titan Summoning (Colossus), Scroll of Titan Summoning (Elemental Cataclysm), Scroll of Titan Summoning (Empyrean), Scroll of Titan Summoning (Kraken), Scroll of Titan Summoning (Tarrasque), Spell Scroll (Cantrip), Spell Scroll (Level 1), Spell Scroll (Level 2), Spell Scroll (Level 3), Spell Scroll (Level 4), Spell Scroll (Level 5), Spell Scroll (Level 6), Spell Scroll (Level 7), Spell Scroll (Level 8), Spell Scroll (Level 9)

### Жезлы (7)

Wand of Conducting, Wand of Enemy Detection, Wand of Orcus, Wand of Paralysis, Wand of Pyrotechnics, Wand of Secrets, Wand of Wonder

## Немагические (149, не в каталоге)

- Драгоценные камни (52): Alexandrite, Amber, Amethyst, Aquamarine, Azurite, Banded Agate, Black Opal, Black Pearl, Black Sapphire, Bloodstone, Blue Quartz, Blue Sapphire, Blue Spinel, Carnelian, Chalcedony, Chrysoberyl, Chrysoprase, Citrine, Coral, Diamond, Emerald, Eye Agate, Fire Opal, Garnet, Hematite, Jacinth, Jade, Jasper, Jet, Lapis Lazuli, Malachite, Moonstone, Moss Agate, Obsidian, Onyx, Opal, Pearl, Peridot, Quartz, Rhodochrosite, Ruby, Sardonyx, Spinel, Star rose quartz, Star Ruby, Star Sapphire, Tiger Eye, Topaz, Tourmaline, Turquoise, Yellow Sapphire, Zircon
- Произведения искусства (50): Bejeweled gold bracelet, Bejeweled ivory drinking horn with gold filigree, Black velvet mask stitched with silver thread, Bottle stopper cork embossed with gold leaf and set with amethysts, Box of turquoise animal figurines, Brass mug with jade inlay, Bronze crown, Bundle of sheet music representing the lost dirges of a famous composer, Carved bone statuette, Carved ivory statuette, Carved wooden harp with ivory inlay and zircon gems, Ceremonial gold armor with black pearls, Cloth-of-gold vestments, Copper chalice with silver filigree, Detailed, life-sized dragonborn skull cast in electrum, Embroidered glove set with jewel chips, Embroidered silk and velvet mantle set with numerous moonstones, Embroidered silk handkerchief, Eye patch decorated with tiny blue sapphires and moonstones, Fine gold chain set with a fire opal, Gilded royal coach or funeral barge, Gold birdcage with electrum filigree, Gold bracelet, Gold circlet set with four aquamarines, Gold comb shaped like a dragon with red garnets as eyes, Gold cup set with emeralds, Gold idol, Gold jewelry box with platinum filigree, Gold locket with a painted portrait inside, Gold music box, Gold ring set with bloodstones, Gold statuette set with rubies, Handheld mirror set in a painted wooden frame, Jade game board with gold playing pieces, Jeweled anklet, Jeweled gold crown, Jeweled platinum ring, Necklace string of small pink pearls, Obsidian statuette with gold fittings and inlay, Old masterpiece painting, Painted gold war mask, Pair of engraved bone dice, Platinum bracelet set with an emerald, Set of gold nesting dolls, Silk vestments with gold embroidery, Silver and gold brooch, Silver chalice set with moonstones, Silver ewer, Silver necklace with a gemstone pendant, Well-made tapestry that is 10 feet by 10 feet
- Торговые товары/провизия (26): Canvas (1 sq. yd.), Chicken, Cinnamon, Cloves, Copper, Cotton Cloth (1 sq. yd.), Cow, Flour, Ginger, Goat, Gold, Gold Bar (5-pound), Iron, Linen (1 sq. yd.), Ox, Pepper, Pig, Platinum, Saffron, Salt, Sheep, Silk, Silver, Silver Bar (2-pound), Silver Bar (5-pound), Wheat
- Алхимия/яды/взрывчатка (21): Assassin's Blood, Bomb, Burnt Othur Fumes, Carrion Crawler Mucus, Dynamite Stick, Essence of Ether, Fragmentation Grenade, Grenade Launcher, Gunpowder (keg), Gunpowder (powder horn), Lolth's Sting, Malice, Midnight Tears, Oil of Taggit, Pale Tincture, Purple Worm Poison, Serpent Venom, Smoke Grenade, Torpor, Truth Serum, Wyvern Poison
