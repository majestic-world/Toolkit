.DEFAULT_GOAL := build
CONFIGURATION ?= Release
NODE ?= node
BUILD_SCRIPT := scripts/build.mjs
RUN_BUILD = $(NODE) "$(BUILD_SCRIPT)" --configuration "$(CONFIGURATION)"

.PHONY: build macos linux dist run deploy deploy-preview

# Windows (win-x64, Native AOT)
build:
	$(RUN_BUILD) --platform windows

# macOS (osx-<host arch>, Native AOT + signed .app bundle); run on a Mac
macos:
	$(RUN_BUILD) --platform macos

# Linux (linux-<host arch>, Native AOT); run on Linux
linux:
	$(RUN_BUILD) --platform linux

# Windows build + Inno Setup installer
dist:
	$(RUN_BUILD) --platform windows --installer

# make dist + GitHub Release (Latest) read by the app's self-update; deploy-preview builds without publishing
deploy deploy-preview:
	@$(NODE) scripts/deploy.mjs --make "$(MAKE)" $(if $(filter deploy-preview,$@),--dry-run)

# Development run (Debug, build/Debug/). -tl:off: the MSBuild terminal logger redraws the build line many times a second, which makes the terminal cursor flicker.
run:
	dotnet run --project src -tl:off
