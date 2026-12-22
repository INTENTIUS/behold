//go:build js && wasm

// Command kustomize is kustomize's own library compiled to WebAssembly for
// behold's folder page. It defines one global function:
//
//	beholdKustomizeBuild(files, dir, options) => {yaml} | {error}
//
// files maps absolute POSIX paths to text (or a Uint8Array), dir is the
// kustomization directory, options is {enableHelm?: boolean}. The yaml is what
// `kustomize build <dir>` prints for the same files.
package main

import (
	"errors"
	"fmt"
	"net/http"
	"path"
	"regexp"
	"sort"
	"strings"
	"syscall/js"

	"sigs.k8s.io/kustomize/api/krusty"
	"sigs.k8s.io/kustomize/kyaml/filesys"
	"sigs.k8s.io/yaml"
)

// refusedURL is the first URL the library tried to request during a build.
var refusedURL string

// noNetwork answers every HTTP request the library makes with a refusal.
type noNetwork struct{}

func (noNetwork) RoundTrip(r *http.Request) (*http.Response, error) {
	if refusedURL == "" {
		refusedURL = r.URL.String()
	}
	return nil, errors.New("not fetched in a page")
}

var kustomizationNames = []string{"kustomization.yaml", "kustomization.yml", "Kustomization"}

var remoteRef = regexp.MustCompile(`^([a-zA-Z][a-zA-Z0-9+.-]*://|git::|[\w.-]+@[\w.-]+[:/]|(?i:github\.com)[/:])`)

// preflight reads the kustomization at dir and the local ones it lists, and
// refuses what kustomize would need a process or the network for.
func preflight(fs filesys.FileSystem, dir string, enableHelm bool, seen map[string]bool) error {
	if seen[dir] {
		return nil
	}
	seen[dir] = true
	var doc map[string]any
	var file string
	for _, name := range kustomizationNames {
		p := path.Join(dir, name)
		if !fs.Exists(p) {
			continue
		}
		data, err := fs.ReadFile(p)
		if err != nil {
			return nil // kustomize reports it
		}
		if yaml.Unmarshal(data, &doc) != nil {
			return nil // kustomize reports it
		}
		file = p
		break
	}
	if file == "" {
		return nil
	}
	if charts, ok := doc["helmCharts"].([]any); ok && len(charts) > 0 && enableHelm {
		var names []string
		for _, c := range charts {
			if m, ok := c.(map[string]any); ok {
				names = append(names, fmt.Sprint(m["name"]))
			}
		}
		return fmt.Errorf("helmCharts in %s (%s) is not inflated in a page: kustomize runs the helm binary for it", file, strings.Join(names, ", "))
	}
	for _, key := range []string{"resources", "bases", "components"} {
		items, _ := doc[key].([]any)
		for _, item := range items {
			ref, ok := item.(string)
			if !ok {
				continue
			}
			local := ref
			if !path.IsAbs(local) {
				local = path.Join(dir, ref)
			}
			if fs.Exists(local) {
				if fs.IsDir(local) {
					if err := preflight(fs, local, enableHelm, seen); err != nil {
						return err
					}
				}
				continue
			}
			if remoteRef.MatchString(ref) {
				what := "base"
				if ext := path.Ext(ref); key == "resources" && (ext == ".yaml" || ext == ".yml" || ext == ".json") {
					what = "resource"
				}
				return fmt.Errorf("remote %s %s is not fetched in a page", what, ref)
			}
		}
	}
	return nil
}

func run(files js.Value, dir string, enableHelm bool) (string, error) {
	fs := newFolder()
	keys := js.Global().Get("Object").Call("keys", files)
	names := make([]string, keys.Length())
	for i := range names {
		names[i] = keys.Index(i).String()
	}
	sort.Strings(names)
	for _, name := range names {
		if !path.IsAbs(name) {
			return "", fmt.Errorf("file path %q is not absolute", name)
		}
		v := files.Get(name)
		var data []byte
		if v.Type() == js.TypeString {
			data = []byte(v.String())
		} else {
			data = make([]byte, v.Get("length").Int())
			js.CopyBytesToGo(data, v)
		}
		fs.add(name, data)
	}
	if remoteRef.MatchString(dir) && !fs.Exists(dir) {
		return "", fmt.Errorf("remote base %s is not fetched in a page", dir)
	}
	dir = path.Clean(dir)
	if err := preflight(fs, dir, enableHelm, map[string]bool{}); err != nil {
		return "", err
	}

	// The options `kustomize build` runs with when no flag is given.
	opts := krusty.MakeDefaultOptions()
	opts.Reorder = krusty.ReorderOptionUnspecified
	opts.PluginConfig.HelmConfig.Enabled = enableHelm
	opts.PluginConfig.HelmConfig.Command = "helm"

	refusedURL = ""
	m, err := krusty.MakeKustomizer(opts).Run(fs, dir)
	if refusedURL != "" {
		return "", fmt.Errorf("remote resource %s is not fetched in a page", refusedURL)
	}
	if err != nil {
		text := err.Error()
		if strings.Contains(text, "external plugins disabled") {
			return "", fmt.Errorf("exec and containerized plugins and KRM functions are not run in a page: %s", text)
		}
		if enableHelm && strings.Contains(text, "exec: ") {
			return "", fmt.Errorf("Helm charts are not inflated in a page, kustomize runs the helm binary for them: %s", text)
		}
		return "", err
	}
	out, err := m.AsYaml()
	return string(out), err
}

func build(_ js.Value, args []js.Value) (result any) {
	defer func() {
		if r := recover(); r != nil {
			result = map[string]any{"error": fmt.Sprintf("kustomize failed: %v", r)}
		}
	}()
	if len(args) < 2 || args[0].Type() != js.TypeObject || args[1].Type() != js.TypeString {
		return map[string]any{"error": "beholdKustomizeBuild(files, dir, options): files is an object and dir a string"}
	}
	enableHelm := len(args) > 2 && args[2].Type() == js.TypeObject && args[2].Get("enableHelm").Truthy()
	out, err := run(args[0], args[1].String(), enableHelm)
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	return map[string]any{"yaml": out}
}

func main() {
	http.DefaultTransport = noNetwork{}
	js.Global().Set("beholdKustomizeBuild", js.FuncOf(build))
	select {}
}
