For v2:

-  Vencord modifies the Discord client by  patching the application's core JavaScript files directly on your disk, rather than drawing over the window (the "overlay technique"). Because Discord is built on Electron (a framework that runs web technologies on the desktop), Vencord can inject its own code into the client's startup process, effectively becoming part of the app itself. [1, 2, 3]  
The following points detail how this integration works: 
1. Direct File Patching (The Injection) Instead of running as a separate program, Vencord modifies the Discord files stored on your computer. 

• Target: The installer locates your Discord installation (e.g., in  on Windows) and targets specific entry points, typically found within the  or  modules. 
• Modification: It edits a startup file (such as  or a preload script) to include a command that loads Vencord's main bundle ( folder) alongside Discord's standard code. 
• Result: When you launch Discord, it blindly executes Vencord's code as if it were part of its original programming. 

2. Webpack & React Hooking (Deep Integration) Once loaded, Vencord integrates fully by hooking into the internal frameworks Discord uses to build its UI. 

• Webpack Injection: Discord uses Webpack to bundle its code. Vencord intercepts this system to "search" for specific internal modules (e.g., the module that handles message sending or the user settings menu). 
• React Patching: Discord's interface is built with React. Vencord can "monkey-patch" (modify at runtime) specific functions, such as . This allows it to insert its own buttons, menus, and settings directly into Discord's component tree. 

	• Example: To add a "Download" button to an image, Vencord doesn't float a button on top; it modifies the code responsible for rendering the image modal to include a download button natively. [13, 15]  

3. Main & Renderer Process Access Vencord operates within both main contexts of the Electron app: 

• Renderer Process: Most plugins run here, manipulating the DOM and CSS directly (changing themes, hiding elements) just like a browser extension. 
• Main Process: It also has a native entry point running in Node.js, allowing it to perform system-level tasks that a web page can't do, such as accessing the file system to save plugin settings or bypassing certain Content Security Policy (CSP) restrictions. [10]  

4. Why No Overlay? An "overlay" (like the Steam or Discord game overlay) is a separate visual layer drawn on top of a window. Vencord avoids this because: 

• It alters the source code executing in the window. 
• It shares the same event loop and memory space as Discord. 
• It renders its UI using the exact same CSS and HTML engine as Discord itself. 

Because it modifies the physical files, Vencord is often removed when Discord updates (as the update replaces the patched files with fresh ones), requiring you to run the installer/patcher again or use an auto-patcher. [18, 19, 20]  

AI can make mistakes, so double-check responses

[1] https://wiki.vencord.dev/index.php?title=Vencord&mobileaction=toggle_view_desktop
[2] https://github.com/SpacingBat3/WebCord
[3] https://www.youtube.com/watch?v=G1K0Mb-rLBU
[4] https://sourceforge.net/projects/vencord/files/devbuild/vencordDesktopPreload.js/
[5] https://docs.vencord.dev/installing/
[6] https://vencord.dev/download/
[7] https://github.com/Vencord/Installer/blob/main/patcher.go
[8] https://github.com/Vendicated/Vencord
[9] https://vencord.dev/source
[10] https://docs.vencord.dev/plugins/
[11] https://github.com/aurickk/SilentEdit-Vencord
[12] https://vencord.dev/plugins/UserVoiceShow
[13] https://github.com/Vencord/builds/blob/main/patcher.js.map
[14] https://itnext.io/reversing-nodejs-malware-part-2-analysing-the-source-code-a31c316ff4f
[15] https://www.youtube.com/watch?v=ZpJxwpyJpq4
[16] https://github.com/Loukious/Vencord
[17] https://github.com/Vendicated/Vencord
[18] https://github.com/isratmim643-ux/VencordAutoPatcher
[19] https://www.reddit.com/r/BetterDiscord/comments/1s2v733/user_plugins_and_reinstalling_vencord/
[20] https://github.com/AaronWijesinghe/BetterVencordPatch

