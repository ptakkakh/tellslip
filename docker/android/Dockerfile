# Builds the Android app on Linux, where native build paths have no length
# limit. Used locally (compose.yaml, service "android") and in CI.

FROM node:22-bookworm-slim AS node

FROM eclipse-temurin:21-jdk-noble

ARG CMDLINE_TOOLS=17093898
ARG CMDLINE_TOOLS_SHA1=004febf4fc1c08a429c3a8bb9811ce5b48c69652

ENV ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    GRADLE_USER_HOME=/root/.gradle \
    CI=1
ENV PATH=$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH

RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip rsync git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN curl -fsSL -o /tmp/tools.zip \
      "https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip" \
 && echo "${CMDLINE_TOOLS_SHA1}  /tmp/tools.zip" | sha1sum -c - \
 && mkdir -p $ANDROID_HOME/cmdline-tools \
 && unzip -q /tmp/tools.zip -d $ANDROID_HOME/cmdline-tools \
 && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm /tmp/tools.zip

# Versions from node_modules/react-native/gradle/libs.versions.toml.
RUN yes | sdkmanager --licenses > /dev/null \
 && sdkmanager --install \
      "platforms;android-37.0" \
      "build-tools;37.0.0" \
      "ndk;27.1.12297006" \
      "cmake;3.22.1" > /dev/null

COPY build.sh /usr/local/bin/build-android
RUN sed -i 's/\r$//' /usr/local/bin/build-android && chmod +x /usr/local/bin/build-android

WORKDIR /work
ENTRYPOINT ["build-android"]
