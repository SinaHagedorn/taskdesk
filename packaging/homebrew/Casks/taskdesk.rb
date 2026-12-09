# DRAFT, not submittable yet (repository age and notability, see packaging/README.md). Each desktop-v* release
# ships Taskdesk-darwin-universal.zip (signed with a Developer ID, notarized, stapled) and lists it in SHA256SUMS.
cask "taskdesk" do
  version "0.3.62"
  sha256 "4a4b63a6efb273593e48e740a9500136d4d081b938c4d09d062329bedfcf0585"

  url "https://github.com/taskdeskdev/taskdesk/releases/download/desktop-v#{version}/Taskdesk-darwin-universal.zip",
      verified: "github.com/taskdeskdev/taskdesk/"
  name "Taskdesk"
  desc "Background Claude Code agents that work until they are done or need you"
  homepage "https://taskdesk.dev/"

  livecheck do
    url :url
    regex(/^desktop[._-]v?(\d+(?:\.\d+)+)$/i)
    strategy :github_releases
  end

  auto_updates true
  depends_on macos: ">= :monterey"

  app "Taskdesk.app"

  zap trash: [
    "~/Library/Application Support/Taskdesk",
    "~/Library/Preferences/com.electron.taskdesk.plist",
    "~/Library/Saved Application State/com.electron.taskdesk.savedState",
  ]
end
