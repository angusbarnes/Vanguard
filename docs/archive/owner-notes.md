# TODO
NOTE: If you are claude or another LLM agent, please ignore this file. These notes are incomplete and unhelpful.


oil refinery, more pins, random color assignment, update battle colors assignment,update barracks defense UI to be toggle button with emoji. Displayed dates should correspond to actual real world event time regardless of world speed. In world dates should be removed and replaced with a day counter. Army numbers should be largely cosmetic and not globally increment, choose the lowest available number greater than 0. Can be renamed. We should examine database clutter and the need for the ledger system. I don't want to be making useless or verbose logs beyond what the DB's can or should be handling. simultaneous buildings should be restricted (by population? which is limited by food and housing?). Food from farms. limit capital auto collection to 12 hours (either track 12 hours production or schedule for first 12 hours after player offline and auto collect when player logs in)

For art, I propose a new approach: Each asset exists in the repo as its own single sprite file, but we have a command or build step that can generate the full sprite sheets. I suspect this will help when we want to add spritesheet animations. We can add a coresponding sprite_file.meta.json file which contains the sequence. This is how minecraft handles it, which I quite like. Also makes it easier for multiple artists to work on art simulataneously without conflicts
- purge scheduled events when complete (batch removals)
- Re-build UI menu's to allow building selection first and placement second
- Assets in a card style inventory that can be searched. Seperate tab for buildings
- Levelling for buildings (part of research)
- Quality system (more produced better quality)
- MCP server for AI players
- Resource summary to list top 3 resources, view tab to see full list.
- On map start with WASD controllable player to get basic first resources
- Client side renderings of NPC's collecting resources (on demand for you, random when viewing non-owned)
- by default hide resources unless in a propecting mode (or placing building)
- research how individual army unit simulations would work and what would need to be changed
- Alert markers when local storage is full
- improve graphics
- simplify data-driven additions for items and resources. Already pretty good, but should be able to specify generation rates and methods in the resource definition
- overhaul resource distribution methods
- Custom tilemap (riley can make??)
- simplify reset command (one liner for full reset)
- allow forced map regen even (trust admins to use this carefully)
- Named capitals
- Company / country registration and selection
- mine and lumber mill retargetting / maybe mine's can mine 1 resource per level?
- resource depletion (must last long time for mines) / levelling can allow better extraction / extraction curves work up to peak before slowing down
Construction locks the whole world	Lock a region instead
Every player receives the whole map and all building updates	Send only what's near their view
Hourly auto-collection adds a lot of ledger history	Combine entries, archive old ones
Live messages pass through PostgreSQL	Move them to Redis or similar