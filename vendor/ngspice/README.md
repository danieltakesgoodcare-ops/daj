# ngspice, the circuit simulator

DAJ runs circuits with [ngspice](https://ngspice.sourceforge.io/), compiled to WebAssembly by the npm package [eecircuit-engine](https://github.com/eelab-dev/EEcircuit-engine) 1.9.0. It runs inside DAJ, on your computer, with no access to your files or the internet.

- `spice.wasm`: ngspice itself, unchanged from the package. SHA-256 `0c4bef30f07698221b38c17d731e909548122abfd10c7286ddd10da102315004`
- `ngspice.js`: the small loader from the same package, as a CommonJS file. The package's chip libraries are left out.

To use another build of ngspice, replace these two files. DAJ starts them from `simulate-worker.js`.

## Licenses

eecircuit-engine is MIT (`LICENSE-eecircuit-engine.txt`). ngspice is under the Modified BSD license below, with a few parts under others: numparam and KLU (LGPL 2 or newer, or LGPL 2), sparse (MIT), OSDI (MPL 2.0), and XSPICE and the numerical devices (public domain). Source code for all of it: <https://sourceforge.net/p/ngspice/ngspice/> and <https://github.com/eelab-dev/EEcircuit-engine>.

> Copyright 1985 - 2018, Regents of the University of California and others
>
> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
