//go:build js && wasm

package main

import (
	"errors"
	"fmt"
	"io/fs"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"sigs.k8s.io/kustomize/kyaml/filesys"
)

// folder is the picked folder as a read-only filesys.FileSystem. kyaml's own
// in-memory one takes only names of [a-zA-Z0-9-_.:], so a single file with a
// space in its name would fail every build.
type folder struct {
	files map[string][]byte
	dirs  map[string]map[string]bool // directory to the names in it
}

var _ filesys.FileSystem = folder{}

var errReadOnly = errors.New("a page writes no file")

func newFolder() folder {
	return folder{files: map[string][]byte{}, dirs: map[string]map[string]bool{"/": {}}}
}

func abs(p string) string { return path.Join("/", p) }

func (f folder) add(p string, data []byte) {
	p = abs(p)
	f.files[p] = data
	for p != "/" {
		parent, name := path.Dir(p), path.Base(p)
		if f.dirs[parent] == nil {
			f.dirs[parent] = map[string]bool{}
		}
		f.dirs[parent][name] = true
		p = parent
	}
}

func missing(op, p string) error { return &fs.PathError{Op: op, Path: p, Err: syscall.ENOENT} }

func (f folder) IsDir(p string) bool { return f.dirs[abs(p)] != nil }

func (f folder) Exists(p string) bool {
	_, ok := f.files[abs(p)]
	return ok || f.IsDir(p)
}

func (f folder) ReadFile(p string) ([]byte, error) {
	if data, ok := f.files[abs(p)]; ok {
		return append([]byte(nil), data...), nil
	}
	if f.IsDir(p) {
		return nil, &fs.PathError{Op: "read", Path: p, Err: syscall.EISDIR}
	}
	return nil, missing("open", p)
}

func (f folder) ReadDir(p string) ([]string, error) {
	entries := f.dirs[abs(p)]
	if entries == nil {
		return nil, missing("open", p)
	}
	names := make([]string, 0, len(entries))
	for name := range entries {
		names = append(names, name)
	}
	sort.Strings(names)
	return names, nil
}

func (f folder) CleanedAbs(p string) (filesys.ConfirmedDir, string, error) {
	a := abs(p)
	if f.IsDir(a) {
		return filesys.ConfirmedDir(a), "", nil
	}
	if _, ok := f.files[a]; !ok {
		return "", "", fmt.Errorf("evalsymlink failure on '%s' : %w", p, missing("lstat", a))
	}
	return filesys.ConfirmedDir(path.Dir(a)), path.Base(a), nil
}

func (f folder) paths() []string {
	all := make([]string, 0, len(f.files)+len(f.dirs))
	for p := range f.files {
		all = append(all, p)
	}
	for p := range f.dirs {
		all = append(all, p)
	}
	sort.Strings(all)
	return all
}

func (f folder) Glob(pattern string) ([]string, error) {
	var out []string
	for _, p := range f.paths() {
		ok, err := path.Match(pattern, p)
		if err != nil {
			return nil, err
		}
		if ok {
			out = append(out, p)
		}
	}
	return out, nil
}

type info struct {
	name string
	size int64
	dir  bool
}

func (i info) Name() string { return i.name }
func (i info) Size() int64  { return i.size }
func (i info) Mode() fs.FileMode {
	if i.dir {
		return fs.ModeDir | 0o555
	}
	return 0o444
}
func (i info) ModTime() time.Time { return time.Time{} }
func (i info) IsDir() bool        { return i.dir }
func (i info) Sys() any           { return nil }

func (f folder) Walk(root string, walk filepath.WalkFunc) error {
	root = abs(root)
	if !f.Exists(root) {
		return walk(root, nil, missing("lstat", root))
	}
	var skipped []string
next:
	for _, p := range f.paths() {
		if p != root && !strings.HasPrefix(p, strings.TrimSuffix(root, "/")+"/") {
			continue
		}
		for _, s := range skipped {
			if strings.HasPrefix(p, s+"/") {
				continue next
			}
		}
		err := walk(p, info{path.Base(p), int64(len(f.files[p])), f.IsDir(p)}, nil)
		if err == filepath.SkipDir && f.IsDir(p) {
			skipped = append(skipped, p)
		} else if err != nil {
			return err
		}
	}
	return nil
}

func (f folder) Create(p string) (filesys.File, error) { return nil, errReadOnly }
func (f folder) Open(p string) (filesys.File, error)   { return nil, errReadOnly }
func (f folder) Mkdir(string) error                    { return errReadOnly }
func (f folder) MkdirAll(string) error                 { return errReadOnly }
func (f folder) RemoveAll(string) error                { return errReadOnly }
func (f folder) WriteFile(string, []byte) error        { return errReadOnly }
